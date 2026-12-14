# 记账 App 角色交接文档（docs/10）

> 日期：2026-12-03（Asia/Shanghai，UTC+8）
> 状态：项目暂停中；本文件是给**零上下文新 bot** 的入口。先读本文，再按「文档索引」下钻，不要依赖已删除的旧角色 bot 对话或记忆。
> 撰写背景：原先 5 个角色 bot（设计、前端、后端、运维、QA）将被删除，改由 1～2 个新 bot 继续开发，并计划重构前端视觉。删除会丢掉旧 bot 的对话和记忆，故把未落库的约定、坑和进度写在这里。

---

## 1. 怎么用这份文档

读完本文后，按任务再打开它引用的文档即可开工。本文只写「别处没有、或别处已过时、或分散在多处必须汇总」的内容；已有完整专文的，只给路径和要点，不重复全文。

仓库工作副本在共享电脑 `/workspace/jizhang`。Jason 的 Mac 上另有一份克隆：`~/project/sideproject/jizhang`（完整 git 历史，`main` 在 `7cca718`，**没有配 remote**，不含 `ops/secrets`、`node_modules` 和构建产物）。两边都是本地仓，目前都没有推到 GitHub。

---

## 2. 项目目标与约束

产品：只给 Jason 自己用的记账 PWA。主任务是 **5 秒记完一笔**。风格已定为 **A 纸本手账**（米白底、墨黑、朱红点缀、宋体标题、印章式分类）。平台是 iPhone 主屏 + Mac 浏览器，不做原生 App。详细愿景、MoSCoW 和拍板记录见 [00-project-charter.md](00-project-charter.md)、[02-prd.md](02-prd.md)。

### 2.1 必须遵守的硬约束（含立项后的补充裁定）

| 约束 | 说明 | 来源 |
|---|---|---|
| **不买服务器** | 可以接受低成本 serverless（Cloudflare 免费层一类），这是 Jason 能接受的限度 | Jason 口头，补充立项 D2 |
| **Cloudflare 暂不上** | Jason **还没注册** Cloudflare。先把本地和试用体验完善，再上云。不要去申请账号、不要部署 Pages/Workers | 2026-11-30 暂停前裁定 |
| **可用 MiniMax 生图美化** | 开发期可用 MiniMax API 生成静态插画、纸纹、启动图等，由设计规范把关后放进 App。**客户端运行时不得调用任何生图服务** | Jason 口头；规范见 design-system §13 |
| 月云成本目标 ¥0，上限 ¥10 | 见立项书 | charter D2 / §4.3 |
| 不做多币种、不做每晚提醒、单式记账、人民币 | 立项已拍板 | charter D1–D7 |
| 金额以「分」为整数；时区展示 Asia/Shanghai，存储 UTC 毫秒；ULID；一级分类 | PM 决定，可推翻但需记录 | charter、playbook |
| 首包 JS gzip ≤ 200 KB，且相对基线 105.7 KB 增量 ≤ 25 KB；懒加载 chunk ≤ 20 KB | CI 门禁 `pnpm size` | playbook、`app/size-baseline.json` |
| 不引入第三方追踪；秘密不进 git | playbook、security-review | |

立项书里「Cloudflare 免费层、GitHub 私有仓」仍是**目标架构**，但执行顺序已改为：本地完善 → Jason 注册后再上云。`docs/ops/pages-deploy.md`、Terraform 和 CI 是预研，**复工后不要主动去跑远程 apply / 部署**。

### 2.2 当前试用方式

Jason 用 iPhone **走局域网 HTTP IP** 访问，不是 Cloudflare tunnel。最后一次确认的地址是 `http://192.168.1.115:4321`。IP 可能随路由变化。HTTP 局域网**不是安全上下文**：没有 Service Worker、没有「有新版本 · 刷新」提示，普通刷新就会拿到新静态资源。IndexedDB 和主屏图标都绑定 origin（协议+主机+端口）；Mac 的局域网 IP 一变，旧数据会「消失」（其实还在旧 origin 下）。现阶段 Jason 说试用数据不重要，等正式版再说。

---

## 3. 技术栈与目录结构

### 3.1 栈

| 层 | 技术 | 说明 |
|---|---|---|
| 前端 | React 19 + Vite + TypeScript（strict）PWA | 代码在 `app/`。本地优先：Dexie / IndexedDB 是唯一读写源。Workbox，`registerType: prompt` |
| 共享校验 | `@jizhang/schema`（zod/mini，有体积门禁 12 KB gzip） | `shared/schema/`。首包**只能**静态引用 `@jizhang/schema/limits` 和 `@jizhang/schema/system-categories`（都不含 zod）。主入口会带 zod，必须懒加载 |
| 后端（已本地实现，未上云） | Cloudflare Workers + Hono + D1 + R2；Access 登录，Worker 再校验 JWT | `api/`，用 Wrangler + Miniflare 本地跑，不连真实账号。`wrangler.toml` 里的 ID 都是占位，占位配置下数据接口以 `CONFIG_ERROR` 拒绝 |
| 基础设施（预研，未 apply） | Terraform、GitHub Actions | `ops/terraform/`、`.github/workflows/`。仓库还没有 GitHub remote |
| 包管理 | pnpm；Node 24（CI 口径）；zod 钉在 4.6.7 | app / api / shared/schema 各有 lockfile |

关键 ADR：[0001 前端技术栈](adr/0001-前端技术栈.md)、[0007 状态管理](adr/0007-frontend-state-management.md)（React 内置 + Dexie liveQuery，不用 Redux/Zustand）、[0008 图表](adr/0008-chart-library.md)（自绘 SVG，不引入 Chart.js 等）、[0013–0016 同步/JWT/备份/框架](adr/README.md)、[0017 Mac 试用更新](adr/0017-mac试用版一键更新与回滚.md)、[0018 系统分类保护](adr/0018-system-category-protection.md)。

### 3.2 仓库目录

```
app/                 PWA。src/core 纯函数（规划迁到 packages/core）；src/db.ts；src/backup.ts；src/pages、src/components
api/                 Worker。migrations/、openapi.yaml、wrangler.toml
shared/schema/       前后端共用校验。子入口 limits、system-categories
design/              规范与稿：design-system.md、font-glyphs.md、iter1-hifi/、generated/（美术指导与生图记录）
docs/                需求、方案、测试报告、ADR、运维手册（本文件在此）
ops/                 打包脚本、mac-trial、terraform、secrets（gitignored）
.github/workflows/   ci.yml（质量门禁）、qa-iphone.yml（iPhone 回归，待 GitHub 仓建好才真正跑）
```

`.gitignore` 已忽略：`node_modules/`、`dist/`、`ops/secrets/*`、`.env*`、Terraform state、`design/generated/**` 的 png/jpg 原稿、`ops/mac-trial/out/` 等。

`app/src/pages` 目前只有 `LedgerPage`（明细）、`MePage`（我的）、`ComingSoon`（统计 / 预算 / 分类管理等迭代 1 页尚未落地，走占位）。记一笔是底部面板 `RecordSheet`，不是独立路由。

### 3.3 端口（默认只绑 127.0.0.1；局域网试用用 `--host 0.0.0.0`，见 §4.4）

| 端口 | 用途 | 谁用 |
|---|---|---|
| 4321 | 试用静态服务（`serve.mjs` / Mac `~/jizhang-trial`） | 运维 / Jason |
| 4300 | `pnpm e2e:iphone`，QA 独占，不要占用 | QA |
| 5173 | Vite dev | 前端 |
| 4173 | Vite preview（`pnpm preview` 已写 `--host 0.0.0.0`） | 前端 |
| 8787 | `wrangler dev --local` | 后端 |
| 4400 | 设计走查脚本 | 设计 |
| 4500 / 4501 | 运维临时验证 | 运维 |

禁止占用 box 系统端口：1337–1340、2375、5900、6080–6081、8790、13xxx/14xxx、26500、50052。启动前 `ss -ltn | grep :<port>`。playbook §2 里「4321 当前有进程在跑」已经过时：暂停时服务已停，4321 空闲。

协作约定（小步提交、只 `git commit -- <自己的路径>`、测试与门禁）见 [04-team-playbook.md](04-team-playbook.md)。现在如果只剩 1～2 个 bot，路径隔离仍建议遵守，避免和未提交改动缠在一起。

---

## 4. 如何本地跑、测、打包、在 Jason 的 Mac 上更新

### 4.1 前端

```bash
cd /workspace/jizhang/app
pnpm install --frozen-lockfile
pnpm dev                 # 5173
pnpm test                # Vitest
pnpm lint && pnpm format:check && pnpm typecheck
pnpm build && pnpm size  # 构建 + 首包体积门禁
pnpm test:e2e            # Playwright 冒烟（WebKit iPhone + Chromium 离线）
pnpm e2e:iphone          # iPhone 回归套件，占 4300；详见 docs/07e
node scripts/serve.mjs 4321                 # 默认只绑 127.0.0.1
node scripts/serve.mjs --host 0.0.0.0 4321  # 局域网访问
python3 scripts/subset-font.py   # 改了宋体标题用字后必须重跑
python3 scripts/make-icons.py
```

暂停时实测首包约 **109.1 KB**（相对基线 105.7 KB，+3.4 KB），门禁内。

### 4.2 共享 schema 与后端

```bash
cd /workspace/jizhang/shared/schema && pnpm install && pnpm typecheck
# 体积门禁在仓库脚本里（check-schema-size.mjs），主入口上限 12 KB gzip

cd /workspace/jizhang/api
pnpm install
pnpm test && pnpm typecheck
pnpm db:migrate:local
pnpm dev                 # localhost:8787/api/v1/health
```

暂停时 api 测试 **118/118** 通过。后端尚未把系统分类 / 类型不可变规则接到 `api/src` 同步路径（迭代 2 门槛，见 §6 和 08 §2.5）。

### 4.3 打 Mac 试用包

```bash
# 在干净的 main 上打，不要 --allow-dirty（交给 Jason 的包禁止脏工作区）
./ops/m3-pack.sh --out-dir ops/mac-trial/out
```

产物在 `ops/mac-trial/out/`（已 gitignore）：`jizhang-mac-trial-<YYYYMMDDHHMMSS-短哈希>.tar.gz` 及其 `.sha256`，并附带当时的 `m3-update.sh`、`m3-rollback.sh`、`lib.sh`、`mac-trial-update.md`。设计决策见 [ADR-0017](adr/0017-mac试用版一键更新与回滚.md)，操作说明见 [ops/mac-trial-update.md](ops/mac-trial-update.md)。

**下一个交给 Jason 的包必须从干净的、含暂停后代码的 main 打**（至少包含 `7cca718` 及之后的修复，并含 §4.4 两处脚本缺陷的修复），不要再发 `a58833c`。

### 4.4 Jason Mac 上的安装与更新（含未写进其他文档的坑）

布局（已实测）：

```
~/jizhang-trial/
  releases/20261130115652-a58833c/   # 当前已装版本（源码 a58833c，早于暂停时的 main）
  current -> releases/...            # 软链
  pidfile、logs
```

旧的扁平目录 `~/jizhang-m3` **保留着**，不要删。源码克隆在 `~/project/sideproject/jizhang`。

更新命令（文档原文）：

```bash
# 建议先在当前试用 origin 里导出 JSON（现阶段 Jason 认为数据不重要，但仍建议做）
chmod +x m3-update.sh
# ${VAR} 已修复，不再必须 LC_ALL=C；加上仍然无害
./m3-update.sh --root ~/jizhang-trial --port 4321 --host 0.0.0.0 ./jizhang-mac-trial-<版本>.tar.gz
```

重启（服务在暂停时已停，4321 空闲）：

```bash
cd ~/jizhang-trial
./current/m3-up-mac.sh --host 0.0.0.0
# 手机：http://<当前局域网IP>:4321
# --host 会写入 run/host，之后更新/重启若省略该参数会沿用上次
```

回滚用同目录的 `m3-rollback.sh`。脚本只动本根目录的静态服务（按 pidfile），不要 `pkill`，不要碰 cloudflared。

#### 坑 1：bash 3.2 + UTF-8 下 `$VER（` 会崩（已在提交 86a6f6e 修复）

`m3-update.sh` 在 macOS bash 3.2、UTF-8 locale 下，大约第 140 行曾报 `VER�: unbound variable`。原因是 `"$VER（"` 这种**变量名后紧跟全角括号**，bash 3.2 把后面的字节算进变量名。临时绕过曾是 `LC_ALL=C LANG=C`。正式修复已把 `ops/` 下脚本的常规参数展开改成 `${VAR}` 写法（特殊变量 `$1` / `$@` / `$?` 等未改语义）。

#### 坑 2：`serve.mjs` 只绑 127.0.0.1，局域网 IP 访问失败（已在提交 8c75e15 修复）

源码 `app/scripts/serve.mjs` 原先写死 `.listen(port, '127.0.0.1', ...)`。Jason 用 `http://192.168.1.115:4321` 访问，绑环回就连不上。PM 曾在 **已安装的 release 副本**里手工改成 `0.0.0.0`，那份手工修改只存在于当时的已装副本。现已给 `serve.mjs` 增加 `--host`（默认仍 `127.0.0.1`），`m3-up-mac.sh` / `m3-update.sh` 可透传，值写入 `run/host` 以便下次沿用。局域网试用显式传 `--host 0.0.0.0`。不要把旧副本上的手工修改当成唯一来源。

#### 坑 3：大文件从 box 拷到 Mac

共享电脑把多 MB 的包拷到 Jason 的 Mac 时，整文件传输曾失败（约 8 MB、31 MB 都失败）。**按 2 MB 分块传输，到 Mac 上再 `cat` 拼回并核对 sha256**，可以成功。更新包和仓库 bundle 都走这条路。

#### 坑 4：HTTP 局域网没有 SW 更新提示

见 §2.2。告诉 Jason「普通刷新即可」，不要等「有新版本 · 刷新」。从 Safari 地址栏打开和从主屏图标打开不是同一个完整 PWA 环境；导出、字体边缘、主屏图标需要真机看一眼（见 QA 交接）。

#### 坑 5：`pages-deploy.sh` 在 `$()` 里嵌 heredoc，macOS bash 3.2 的 `bash -n` 过不了（已修复）

`ops/pages-deploy.sh` 曾在命令替换里直接写 `$(python3 - … <<'PY' …)`（解析 index.html 里的 manifest 路径、从响应头取 Content-Type）。macOS bash 3.2 做 `bash -n` 时会报 unexpected EOF while looking for matching 单引号。已把 heredoc 挪到函数体内，调用处只保留 `$(fn …)`，行为不变。GNU bash 4+ 的 `bash -n` 原先就能过，所以只在 bash 3.2 下能发现。不要再把 heredoc 嵌进 `$()`。

---

## 5. 各角色当前进度和最后提交

暂停点（2026-11-30 12:38 UTC+8）本地 `main` 在 **`7cca718`**，工作区干净，各临时端口已关。没有 push（本来也没有 remote）。

| 角色 | 最后提交 | 要点 |
|---|---|---|
| 前端 | **`7cca718`**（文档）；功能码到 `488220a` | P2/P3 小批次已交：`407b695` toast 跟随底部面板、`2f0d9d4` 点击区 ≥44、`795cf9f` SE 键盘遮挡、`f056052` toast 按时长、`58e01c2` 保存失败人话文案。`488220a` 修了「我的」页 toast 盖住版本号（PM 曾说先不修，但提交发生在指示到达前，**已保留不撤回**）。空状态插画已入库（`3fe394a`）。「我的」页有版本号，可长按复制（`3b24569`） |
| QA | **`9b5a233`**（在 `7cca718` 祖先中） | iPhone 套件 `pnpm e2e:iphone`：52 条，37 通过 / 0 失败 / 15 预期失败（这是在前端小批次**之前**的代码上跑的）。`qa-iphone.yml` 已按运维意见改完。文档 07e 有「暂停时未做」 |
| 后端 | **`63971ec`**（文档）+ `1663de4`（代码） | `checkCategoryChange` 已进 `@jizhang/schema/system-categories`。迭代 2 门槛（服务端单条拒绝 + openapi 枚举）未做，记在 08 §2.5。未改 `api/src` 同步逻辑、未改 `app/` |
| 设计 | **`6920a7e`**（规范 v1.2.8） | 分类类型创建后不可改；系统分类不能删/隐藏的面板文案在 `db713c7`（v1.2.7）；报错文案在 `31d2787`（v1.2.6）。高保真与美术指导已定稿 |
| 运维 | **`d71c581`** | Mac 一键更新/回滚与从旧 `m3-mac` 迁移文档，并实测换包后数据保留。交付物曾在 `ops/mac-trial/out/`。Pages 部署任务继续暂停。bash `${VAR}` 已在 `86a6f6e` 修复，`--host` 已在 `8c75e15` 加上 |

说明：仓库里设计类提交的 git author 常常是「记账App-运维」，因为共享 box 的 `user.name` 会被后提交的角色覆盖。认提交号和路径，不要只认 author。

### 5.1 迭代 1 还没做完的功能（前端为主）

已有：明细、记一笔、我的（导出 JSON/CSV、恢复、版本号）、空状态插画、PWA 基础、本地备份校验、部分统计/预算**纯函数**（`src/core/stats.ts`、`budget.ts`）。

未落地或未完成（详见 [09-iter1-frontend-plan.md](09-iter1-frontend-plan.md) 与 07e 预期失败表）：

- 分类管理页（含系统分类保护 UI、类型只读、按入口新增类型）
- 统计页、预算页（规范和高保真已有，页面还是 ComingSoon）
- 5f/5g 全屏导出预览页（「复制全部」）
- 读屏删除入口
- 接入 `checkCategoryChange`（恢复路径、将来的分类编辑；`core/sync.ts` 放到迭代 2）
- 「…」字补进 JZ Serif 子集，或换成子集里已有的占位符
- 微信/支付宝账单导入是立项 Must，但排在迭代 2 附近，见 PRD

工时曾估迭代 1 共 109.5h（P0 54h、P1 41h，另加系统分类等收尾）。数字仅供参考。

---

## 6. 暂停时的遗留问题与恢复顺序

权威清单在 [07e-iphone-regression-suite.md](07e-iphone-regression-suite.md)「暂停时未做」和 [09-iter1-frontend-plan.md](09-iter1-frontend-plan.md) **§13**。复工按下面顺序，不要颠倒。

**1. QA：三机型回归前端 P2/P3 批次（复工第一件事）**

- 提交：`407b695`、`2f0d9d4`、`795cf9f`、`f056052`、`58e01c2`，以及已保留的 `488220a`。
- 机型：iPhone SE（375×667）、iPhone 14（390×844）、iPhone 15 Pro Max（430×932），WebKit。暂停前的修改前后对比图在共享电脑 `/workspace/jizhang-shots/p2-batch/`（**未入库**，box 重建可能丢失）。
- 去掉已修好的预期失败标记：点击区、三条保存失败文案、「界面不出现技术细节」、版本号复制提示 2 秒，以及随这批变绿的条目。在含这批提交的构建上，这些用例会 **unexpected pass**，这是预期，不是新缺陷。
- 重新生成 `app/tests/iphone/__screenshots__/record-sheet-error.png`（文案已按 31d2787 改，旧基线对不上）。
- 确认两条已知问题：①「我的」页复制 toast 盖住版本号——`488220a` 声称已修，需回归确认；② SE 上保存失败、错误条占高时，分类区最后一行可能被钉住的渠道行裁掉一点，可上滑看到，**尚未改布局**。

**2. 前端：接入 `checkCategoryChange`，做分类编辑面板**

- 函数在 `1663de4`，用法见 `shared/schema/README.md`。首包只从 `/limits` 和 `/system-categories` 引用，并实测首包体积和「首包不含 zod」。
- 编辑 / 恢复：不 ok 则跳过并记入 rejected，**type 违规保留本地版本、不写入**。`checkCategoryRef` 只处理历史脏数据：支出改挂 `cat_exp_uncategorized`（待分类），收入改挂 `cat_inc_other`（其他收入）。
- 分类编辑面板按设计 **v1.2.8 / `6920a7e` §11.3** 和 **`db713c7`**：类型由入口（支出/收入页签）决定，面板不放类型切换，编辑时顶栏只读显示「支出分类」或「收入分类」；系统分类不显示删除和「在记一笔里显示」开关，原删除位置改为一行说明：「系统分类，用来兜底，不能删除或隐藏」。不加锁形图标。
- `core/sync.ts` 的合并检查放到**迭代 2 打开同步之前**，不要提前当成本阶段必做。

**3. 前端：5f/5g 全屏导出页**

- 规范 design-system §3A.8，高保真 `design/iter1-hifi` 的 5f/5g。下载失败或主屏模式下常驻「下载没反应？查看并复制内容」；全屏预览等宽字体、底部「复制全部」，toast 不得挡住按钮。QA 已有预期失败用例（`export-fallback.spec.ts`）。

**4. 前端：字体子集缺「…」**

- QA 新发现的 P3：「我的」页记录条数加载占位「…」不在 JZ Serif 子集里，会短暂显示成系统字体。补字（注意 21.5 KB 上限、关闭 hinting）或改用子集已有字符。

**5. 运维：修脚本后，从干净 main 打新包**

- `${VAR}` 已在 `86a6f6e` 修复，`serve.mjs --host` 已在 `8c75e15` 加上（默认 127.0.0.1）。**尚未**从干净 main 打包发给 Jason；等前端重构完再打新包。更新时 `LC_ALL=C` 不再必须，加上仍然无害。

**6. 后端：迭代 2 打开同步的门槛（不要在未完成时打开同步）**

见 [08-backend-design.md](08-backend-design.md) **§2.5** 和 ADR-0018：

1. 服务端 push 对 categories 逐条调用 `checkCategoryChange(现有 | undefined, 新记录)`，违反的**单条拒绝**，`rejected.code` 为 `SYSTEM_CATEGORY` 或 `CATEGORY_TYPE_IMMUTABLE`；`openapi.yaml` 拒绝码枚举补上这两项，并补测试。
2. 前端 `core/sync.ts` 写入前同样调用；系统分类违规可写入 `normalizeSystemCategory` 修复后的版本，type 违规保留本地。

**不要立刻做的：** Cloudflare 注册与 Pages/Workers 部署；给试用环境补 LAN-IP 文档章节（PM 已说不用补）；旋转 MiniMax key 要等设计/生图阶段结束再提醒 Jason。

---

## 7. 前端重构时必须保留的行为 / 数据契约

视觉可以重构，也鼓励在纸本手账语言里做更好的审美，但下面这些**不能悄悄改掉**。改契约必须先改 schema / 测试 / 文档，并保证旧备份和已装试用版能升级。

### 7.1 Dexie schema（数据库名 `jizhang`）

源码 `app/src/db.ts`。版本只加不改已有表：

| 版本 | 内容 |
|---|---|
| v1 | `transactions`（`id, occurred_at, [category_id+occurred_at], updated_at, &[source+external_id]`）、`categories`、`budgets`、`settings` |
| v2 | 新增 `category_rules`、`import_batches`、`budget_alerts`（仅本地） |
| v3 | 表结构不变；把从未改过的种子分类规范成 `created_at = updated_at = 0`、`device_id = 'seed'` |
| v4 | 新增 `outbox: [table+id]`；升级时把非原始种子的已有记录入队 |

可同步的 5 张表：`transactions`、`categories`、`budgets`、`category_rules`、`import_batches`。`settings`、`budget_alerts`、时钟偏移只存本机（裁定 F8）。软删除用 `deleted_at`。所有同步表写入走 `stamp()`（更新 `updated_at`、`device_id`）。金额为整数分，id 为 ULID，时间为 UTC 毫秒。

种子分类用**固定 id**（如 `cat_exp_food`、系统分类 `cat_exp_uncategorized`、`cat_inc_other`），多设备不能各生成一套。系统分类规则见 ADR-0018 与 `@jizhang/schema/system-categories`。

### 7.2 导出 / 恢复格式

- 文件名：`jizhang-export-YYYYMMDD.json` / `.csv`（日期按 Asia/Shanghai）。
- JSON **schema 2**：含分类等表；`raw` 仅本地备份携带，服务端备份没有 `raw`（B1）。解析用 `parseBackupFile`（本地模式允许 raw，最长 16384）。实现与测试见 `app/src/backup.ts`、`app/src/__tests__/export.test.ts`，规则在 `shared/schema`。
- 恢复 / 导入文件上限 **5,242,880 字节**（5 MiB）：用 `@jizhang/schema/limits` 的 `MAX_BACKUP_FILE_BYTES`，在 `file.text()` **之前**用 `file.size >` 判断，正好等于上限允许。
- CSV 的渠道、id 等列要防公式注入（SEC-03）。
- 冲突备份保留最近 5 份（N4）。CURSOR_RESET 时先做应用内冲突备份，失败则保留数据并暂停同步。
- 导出交互：先准备文件，点击时同步调用分享；失败则下载，再不行走 5f/5g。报告真实送达结果，可重试（BUG-M3-04）。
- 导出入口（`feat/export-page`，§3A.8 / 高保真 5a–5c）：「我的」只有一个「全部导出」（`export-all`），打开导出页。5a 选格式（CSV 默认，JSON 完整备份），**不做按月 / 按范围导出**；5b 点「生成」后分批生成（> 300ms 才显示「正在生成 CSV · 已处理 x / N 条」，可取消）；5c 文件卡 +「分享…」（Mac 为「下载文件」），下面常驻「下载没反应？查看并复制内容」打开 5f/5g。数据有新写入（5 张表的条数或最大 `updated_at` 变化）时文件卡标「已过期」，主按钮变「重新生成」。文件名、JSON schema 2、CSV BOM + CRLF 不变，生成结果与 `makeExportFiles` 逐字节一致（单测锁定）。
- **恢复只保留合并式**（Jason 拍板，v1.0 范围）：按记录 id 合并、同一条保留较新的版本（LWW），备份里没有的记录保持不动，**不覆盖本机系统分类的改名**；不提供覆盖式恢复。「我的」里按钮写「从 JSON 恢复（合并，不覆盖）」，下方说明同上（`restore-hint`）。
- **每月导出备份提醒**：状态存 `settings.export_reminder`（只本机，不进备份、不同步）。本月（上海时间）没成功导出过 JSON、最早一笔账超过 7 天时，「我的」顶部显示一条黛青轻提示（`backup-reminder`：「去备份」打开导出页并选中 JSON；「本月不再提醒」）。分享完成、开始下载、在 5f 复制 JSON 都算本月已备份；CSV 不算。「我的」卡片里「每月备份提醒」开关（`backup-reminder-switch`，role=switch）可以彻底关掉。不弹窗、不出 toast、不在明细页出现。

### 7.3 测试依赖的选择器与锚点

重构时不要丢掉这些 `data-testid`（QA / E2E 在用），改名必须同步改测试：

`errbar`、`fab`、`toast`、`app-version`、`me-count`、`export-json`、`export-csv`、`export-status`、`export-retry`（`feat/export-page` 起：`export-json` / `export-csv` 是导出页 5a 的格式单选，`export-status` 是 5c 的「文件已生成」行，`export-retry` 是 5c 的「重试分享」；新增 `export-all`、`export-generate`、`export-share`、`export-reselect`、`export-page`、`export-preview-entry`、`export-preview`、`export-preview-text`、`export-copy-all`、`backup-reminder`、`backup-reminder-switch`）、`import-json`、`sheet`、`sheet-error`、`amount`、`expr`、`summary`、`sum-expense`、`sum-income`、`sum-balance`、`day-group`、`tx-row`（`feat/swipe-delete` 起去掉 `row-actions` 和 `row-edit`，点行直接打开改一笔；新增 `swipe-row`：每行外层的左滑容器；`swipe-del`：左滑停驻后露出的「删除」按钮；`sr-delete`：紧跟每行的读屏删除按钮，视觉隐藏、可聚焦，删完焦点落到「撤销」），以及空状态组件上的 testId。

Service Worker 更新（`fix/sw-update`）：全局提示条 `update-banner`（按钮 `update-now`「更新」、`update-later`「稍后」）；「我的 → 关于」里 `about-current`（当前版本）、`about-remote`（线上版本，取 `/version.json`）、`check-update`（「检查更新」）、`update-status`（检查结果文案）、`update-apply`（发现新版本后的「更新」）、`update-reload`（没有 SW 时的「刷新页面」）。`tests/qa/upgrade.spec.ts` 的升级提示：新包之后点 `update-now`；从更早的包（默认旧包 `680cda2`、线上 `ed1c706` 及以前）升级时，页面仍跑旧代码，只会出旧 toast「有新版本 · 刷新」。

底部面板和版本行使用 `data-toast-anchor`（常量 `TOAST_ANCHOR_ATTR`），toast 跟锚点顶缘上方 12px，避免挡住「删除这笔 / 取消 / 撤销」。不要再写死 292px。

点击区 ≥ 44pt（视觉可以更小，热区必须够）。保存失败文案集中在 `app/src/core/user-errors.ts`，三句都以「保存失败：」开头；技术细节只打 `console.error`，界面不出现异常名。无撤销 toast 默认 2 秒，有撤销 5 秒。

双击保存只能写出一行（BUG-M3-01，`sheet-save-gate.ts`）。Workbox `navigateFallbackDenylist` 必须包含 `/^\/api\//`（F2），否则登录跳转会被换成 index.html。

### 7.4 体积、字体、PWA

- 首包不得把 zod 打进去。
- JZ Serif 子集：28 个标题/印章用字，关闭 CFF hinting，总大小封顶 21.5 KB。字表见 [design/font-glyphs.md](../design/font-glyphs.md)。改用字必须重跑 `subset-font.py`，并用 `pnpm e2e:iphone` 的 canvas 逐字检测（系统兜底字体外形接近，截图比不出来）。
- 运维会在构建时注入版本号到 `version.json` 和 HTML meta；不要再弄丢 `vite.config.ts` 里的注入（曾经在 `a749e5c` 丢过，`3836227` 已恢复）。
- iPhone 套件升级用例默认从 git `680cda2` 构建旧包，在同一 origin 做原地升级，验证数据不丢。改数据库升级逻辑时必须还能从 M3 旧包升上来。

### 7.5 状态管理与图表

保持 ADR-0007 / 0008：不要为了重构引入重量级状态库或图表库。统计页图表自绘 SVG 并懒加载。

---

## 8. 设计角色交接要点

- 风格已锁定 A 纸本手账，不要重新出三套风格让 Jason 再选一遍。规范在 `design/design-system.md`，**当前 v1.2.8**。改规范要升版本号并记变更表。
- 高保真：`design/iter1-hifi/`（HTML/PNG）。Q1–Q12 裁定在 `design/iter1-q-decisions.md` 和规范 §12。
- 字体：`design/font-glyphs.md`。N6：子集关闭 hinting。安全区、standalone、真机字体回退仍待 Jason 在真机上确认。
- 生成素材：规范 §13 + `design/generated/art-direction.md`。提示词和样品记录在 `design/generated/raw/prompts-samples.md`（png/jpg 原稿 gitignore，只提交压缩图和说明）。已过审的 S1/S2 在 `app/src/assets/art/`（webp）。S3 启动图按规范处理。MiniMax **国内端**一次通过：`POST https://api.minimax.cn/v1/image_generation`。文生图不支持透明底，需本地按纸色抠 alpha、清掉伪文字，插画做成空白朱红方印 `#B3261E`，再由代码叠 JZ Serif 印章字。
- 密钥位置（**不要把密钥值写进仓库或本文**）：共享电脑 `ops/secrets/minimax.env`（目录 700、文件 600，已被 gitignore，从未进 git）。Jason 的 Mac 克隆里没有这份文件。生图阶段结束后提醒 Jason 在 MiniMax 后台轮换 key。
- 底栏文案以 App 现用的「明细」为准，不要改回预览稿里的「流水」。
- 深色模式 v1 不做（Q10）。分类不换颜色（Q2），名称最多 6 个字（Q4）。左滑删除在迭代 1 的 P1（后曾升为 P0 验收的一部分，以规范 §3A.6 和高保真 Q12 为准），删除必须能撤销。
- 走查曾提出的 D-01～D-03（数字等宽、错误条挡住取消、分类区靠上）前端已修。真机待确认：主屏图标、导出在 standalone 下、字体边缘。
- 复工若重构视觉：先更新规范和高保真，再改实现；保持「5 秒记一笔」、朱红点缀克制、等宽数字、≥44pt 热区、对比度 AA。

---

## 9. 前端角色交接要点

- 代码在 `app/`。方案总册是 [09-iter1-frontend-plan.md](09-iter1-frontend-plan.md)，暂停遗留在 **§13**。检查清单见该文档 §0 和 playbook §3.2。
- 提交习惯：一项一个提交；提交前跑 lint、format、typecheck、vitest、`pnpm size`。不要改 QA 的测试文件来让用例变绿，应在交付说明里列出预计会翻红（即修好）的 `test.fail`。不要占用 4300。不要删掉 `package.json` 里的 `e2e:iphone` 脚本。
- 已修缺陷不必重做：BUG-M3-01/02/04、SEC-01/02/03、D-01～03、F1/F2/F3/F4/F5/F7/F9/F10、P2/P3 小批次、版本行 toast（488220a，待 QA 回归）。
- 接下来按 §6 的 2→3→4 做。同步相关（`core/sync.ts`、outbox 推送）等迭代 2 门槛齐了再打开。
- 与后端的契约：恢复和分类写入改调 `checkCategoryChange`；引用修正只针对脏数据。共享模块 README 是接口说明的第一来源。
- 已知未改：SE 错误条裁切分类区最后一行。
- 视觉重构时守住 §7。对比截图建议继续用 WebKit 的 SE / 14 / 15 Pro Max。

---

## 10. 后端角色交接要点

- 设计总册 [08-backend-design.md](08-backend-design.md)，评审 [reviews/backend-review-a749e5c.md](reviews/backend-review-a749e5c.md)（有条件通过：P1×1、P2×5，后续多已在共享模块落地）。本地骨架可跑，**没有 Cloudflare 账号，禁止自行注册或花钱**。
- 同步：幂等 push/pull，LWW（`updated_at` + `id`），墓碑软删除。`raw` 不上云。CURSOR_RESET 与冲突备份见 ADR 和 08。
- 安全：Access JWT 再校验（ADR-0014）；安全头（SEC-08）；输入走共享 zod schema；参数化 SQL；日志不记金额和备注。
- 系统分类 API（已交付，zod-free 子入口）：`isSystemCategoryId`、`checkSystemCategoryChange`、`checkCategoryChange`、`normalizeSystemCategory`、`checkCategoryRef`、`FALLBACK_CATEGORY_ID_BY_TYPE`。`checkSystemCategoryChange` 签名保持不变（普通分类改 type 它不拦）。服务端迭代 2 用 `checkCategoryChange` 的主码做 `rejected.code`。
- **未做（08 §2.5）**：把上述检查接到 `api/src` 的 push，以及 openapi 枚举。没做完不要打开同步。
- 引用完整性由客户端保证，服务端不加硬外键（离线乱序批次 + 软删除仍需引用）。
- D1 迁移只增不破；生产回滚靠 Time Travel（上云以后的事）。备份 Cron → R2，恢复脚本 `api/scripts/backup-to-sql.ts`。
- 测试占位值必须是明显假数据，并加 `// gitleaks:allow`。不要动 `.gitleaksignore` 和 `ops/secrets`。CI 有 gitleaks 全历史扫描。

---

## 11. 运维角色交接要点

- 职责和手册：[ops/runbook.md](ops/runbook.md)、[ops/launch-prereqs.md](ops/launch-prereqs.md)、[ops/trial-env.md](ops/trial-env.md)、[ops/pages-deploy.md](ops/pages-deploy.md)、[ops/mac-trial-update.md](ops/mac-trial-update.md)。ADR 0010–0012、0017。
- **现在不要部署 Cloudflare Pages，也不要申请 Token。** `pages-deploy.sh` 已写好（wrangler 钉在 4.169.1），等 Jason 注册并经 PM 转交 Token 再一键上。box 出网只放行 HTTP(S)，cloudflared quick tunnel / tunnelmole / localhost.run 都曾被拦，不要再试。
- Terraform 已在本地 `init` / `fmt` / `validate`（不连后端），从未对真实账号 plan/apply。State 方案见 ADR-0010。
- GitHub 私有仓和 Actions 还没建；`ci.yml` 与 `qa-iphone.yml` 会在 remote 有了之后才跑。`qa-iphone.yml` 已 review：`persist-credentials: false`、触发路径含 `shared/schema/**`、不读 secret、contents: read。截图基线在 Linux box 生成，GitHub runner 字体可能不同，按 07e 处理。
- 试用包与 Mac 更新见 §4.3–4.4。bash `${VAR}` 已在 `86a6f6e` 修复，`--host` 已在 `8c75e15` 加上。已装版本仍是 `a58833c`，落后于当前 main；等通知再从干净 main 打新包，不要自行发给 Jason。
- 密钥：只允许放在 `ops/secrets/`（gitignore）或将来的 GitHub / Wrangler secrets。本文和文档只写路径，不写值。除 MiniMax 外，Cloudflare / GitHub token 都还没有。
- CI 口径：Node 24、pnpm 10、actionlint 1.7.12、gitleaks、shared/schema typecheck + 12 KB 门禁。

---

## 12. QA 角色交接要点

- 故事验收：[03-user-stories.md](03-user-stories.md) 的 Gherkin。计划与报告：06、07、07a–07e、07d（后端 review 反例）。安全审查：[security-review-iter1.md](security-review-iter1.md)。
- 两条命令：`cd app && pnpm test`（单测）和 `pnpm e2e:iphone`（第一层 iPhone 回归，文档 07e）。另有 `pnpm test:e2e` 和 `playwright.qa.config.ts` 下的 QA Playwright（曾记 126 条量级，以当前仓库为准）。
- iPhone 套件要点：WebKit + iPhone 14 参数，`127.0.0.1:4300`；`document.fonts.ready` 后再截图；分享用 mock；离线用 `setOffline`；升级阶段从 `680cda2` 构建旧包（与更早的 `2de3672` 在 `app/` 下无差异）。字体兜底用 canvas 比对，不是截图（自检： 「月」应在子集内，「弃」应落到系统字体）。
- 预期失败表见 07e。复工先回归再摘标记，见 §6.1。不要在暂停遗留未回归时，把 unexpected pass 当新 bug。
- 测不到、必须真机看的：主屏图标 / standalone 导出、字体边缘、安全区实机、IAP 无关（本 App 无购买）。请 Jason 有空时看一眼。
- 只提交 QA 自己的路径；用 worktree 时放 `/workspace/jizhang-qa`，用完 `git worktree remove`。分支 `qa/iphone-font-export` 可能仍在本地，main 已包含所需提交，不要把过期分支误当成工作区。
- 合成数据一律带「示例·」一类前缀，不读真实账单，不读 secrets。

---

## 13. 文档索引

按需阅读，不必一次读完。

| 文档 | 内容 |
|---|---|
| [00-project-charter.md](00-project-charter.md) | 立项、愿景、Jason 拍板 D1–D10、成本与风险 |
| [01-skills-catalog.md](01-skills-catalog.md) | 角色可加载的 skills 目录 |
| [02-prd.md](02-prd.md) | 产品需求 |
| [03-user-stories.md](03-user-stories.md) | 用户故事与 Gherkin |
| [04-team-playbook.md](04-team-playbook.md) | 协作、提交、端口、门禁、各角色 DoD（其中「4321 正在跑」已过时） |
| [05-m3-trial-guide.md](05-m3-trial-guide.md) | M3 试用说明 |
| [06-m3-test-plan.md](06-m3-test-plan.md) / [07-m3-test-report.md](07-m3-test-report.md) | M3 测试计划与报告 |
| [07a](07a-p1-regression.md)–[07d](07d-review-a749e5c-counterexamples.md) | P1 回归、a58833c 包回归、main 586e65e 回归、后端 review 反例 |
| [07e-iphone-regression-suite.md](07e-iphone-regression-suite.md) | iPhone 套件用法、预期失败、**暂停时未做** |
| [08-backend-design.md](08-backend-design.md) | 后端设计；**§2.5 迭代 2 门槛** |
| [09-iter1-frontend-plan.md](09-iter1-frontend-plan.md) | 迭代 1 前端方案、Dexie v2、导出；**§13 暂停遗留与复工顺序** |
| [security-review-iter1.md](security-review-iter1.md) | 迭代 1 前端安全审查 SEC-01..11 |
| [adr/README.md](adr/README.md) | ADR 索引（0001、0007、0008、0010–0018） |
| [ops/](ops/) | 上线前置、Pages（暂缓）、runbook、试用环境、Mac 更新 |
| [reviews/backend-review-a749e5c.md](reviews/backend-review-a749e5c.md) | 后端对 a749e5c 的评审 |
| `design/design-system.md` | UI 规范 v1.2.8 |
| `design/font-glyphs.md` | JZ Serif 子集用字 |
| `design/iter1-hifi/`、`design/iter1-q-decisions.md` | 迭代 1 高保真与 Q 裁定 |
| `design/generated/art-direction.md`、`design/generated/raw/prompts-samples.md` | 生图美术指导与样品记录 |
| `shared/schema/README.md` | 共享模块用法（前端必读） |
| `app/README.md`、`api/README.md` | 目录级快速上手 |

证据与截图：`docs/qa-evidence/`（含 `m3/`、`upgrade/`，以及已入库的 P2/P3 对比 `docs/qa-evidence/p2-batch/`）；`design/m3-screens`、`design/qa-regression-p1`。原始未筛选截图仍可能在 `/workspace/jizhang-shots/`，box 刷新可能丢失。

---

## 14. 复工时建议立刻核对的风险 / 缺口

1. **试用包落后于 main**：Jason 手机上跑的是 `a58833c`，不含 P2/P3 和后续修复。要体验新版必须先修脚本、再打新包、再更新（并告知普通刷新即可）。
2. **`serve.mjs --host` 与 bash `${VAR}` 已分别在提交 `8c75e15`、`86a6f6e` 修复。** 已装的 `a58833c` 仍是旧脚本；下次必须用含这两处修复的新包更新，否则已装副本上手工改过的 `0.0.0.0` 可能被覆盖丢失。
3. **Mac 局域网 IP 会变**，数据按 origin 隔离。正式版不要再用裸 HTTP IP 作为长期方案。
4. **MiniMax key 只在 box 的 `ops/secrets/`**，不在 Jason 的克隆里；不要把 key 写进文档或提交。生图结束后要轮换。
5. **`/workspace/jizhang-shots/` 和部分 design/generated 原稿不在 git**，box 刷新会丢。P2/P3 有价值的对比图已入库 `docs/qa-evidence/p2-batch/`；其余需要的图仍应补入库或重新截。
6. **没有 GitHub remote、没有 Cloudflare 账号**。CI、Pages、远程 D1 都还不能真跑。
7. **playbook / 部分运维文档有过时句子**（4321 仍在跑、默认从 trycloudflare 访问）。以本文 §2、§4 为准。
8. 07e 的预期失败表在前端小批次之后尚未刷新；回归摘标记时以「代码已修 + 用例意图」为准，不要盲目保留 `test.fail`。
9. 真机待办仍开放：主屏图标、standalone 导出、字体边缘、MiniMax 预览观感。这些无法单靠 Playwright 关闭。
10. 若新 bot 重构前端，先保证 §7 契约和 §6 回归顺序，再动大视觉，以免把未摘标记的截图基线和升级用例一起打坏。
