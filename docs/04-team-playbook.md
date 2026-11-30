# 团队协作规范（Team Playbook）v1.0

> 适用于：设计、前端、后端、运维、QA 各角色 bot ｜ 维护：PM bot ｜ 日期：2026-11-30（UTC+8）
> 方法：agent-orchestration-advisor（边界、交接、监控、PM 复核）、context-engineering-advisor（只给必要上下文）。

## 1. 协作模型

```
Jason ⇄ PM bot（唯一接口：需求、决策、验收、汇报）
          │ 任务单（Task Brief）
          ├─ 设计 bot ──┐
          ├─ 前端 bot ──┤  产出物 → PM 复核 → 交给下游 / 汇报 Jason
          ├─ 后端 bot ──┤
          ├─ 运维 bot ──┤
          └─ QA bot ────┘
```

**铁律**
1. 只有 PM 与 Jason 沟通；角色 bot 遇到需求不清，回报 PM，不自行猜测扩大范围。
2. **动手前先写“顶尖从业者检查清单”**：在交付物开头用 5–10 条写出“这个领域最强的人会怎么做这件事”，并说明本次如何做到；PM 复核时会对照检查。
3. 单一事实来源：`/workspace/jizhang/docs/`（需求、ADR）＋ GitHub 私有仓库（代码）。不在聊天里留关键结论。
4. 每个关键技术决定写 ADR（模板见第 4 节），编号 `docs/adr/NNNN-标题.md`。
5. 不做不可逆或花钱的操作（购买、删除云资源、公开仓库、对外发送）——需 PM 向 Jason 获批。
6. 不把 Jason 的真实账单、密钥、Token 提交到仓库或写进日志；测试数据一律脱敏/合成。
7. 时间一律按 Asia/Shanghai（UTC+8）汇报。

### 任务单模板（PM → 角色 bot）
```
任务：<一句话>
背景与链接：<PRD 章节 / 故事 ID / ADR>
范围：<做什么>   不做：<明确排除>
输入：<文件路径>   输出：<文件路径 / PR>
验收：<对应 Gherkin / DoD 条目>
约束：<预算、平台、时限>
需回报：<产出摘要、风险、待决问题>
```

### 交付回报模板（角色 bot → PM）
```
结果：完成 / 部分完成 / 阻塞
产出：<路径或 PR 链接>
检查清单自评：<逐条 ✅/⚠️>
验证证据：<测试结果、截图、命令输出>
风险与待决：<列表>
```

## 2. 公共工程约定（全员遵守）

| 项 | 约定 |
|---|---|
| 仓库 | GitHub 私有单仓（monorepo）：`app/`（PWA）、`api/`（Worker）、`ops/terraform/`（Terraform）、`docs/`。`packages/core` 为规划中的共享纯函数包（金额、预算、导入解析等），目前实现位于 `app/src/core`，抽出后再前后端共用。 |
| 语言 | TypeScript（strict），Node LTS；包管理 pnpm |
| 分支 | trunk-based：`main` 受保护；功能分支 `feat/US-xx-*`；PR 必须 CI 绿 + 自查清单 |
| 提交 | Conventional Commits（`feat:`、`fix:`、`chore:` …），PR 标题引用故事 ID |
| 共享暂存区 | 本仓库多人共用一个暂存区。一律用 `git commit -m "..." -- <自己的路径>` 提交；提交前先 `git diff --cached --name-only` 检查暂存列表里没有别人的文件；不要留下已暂存未提交的文件。禁止裸 `git commit`（不带路径），以免把他人已暂存的改动一并提交。 |
| 金额 | 整数“分”，禁止浮点运算；格式化统一走 `packages/core/money`（规划路径；当前实现位于 `app/src/core`） |
| 时间 | 存 UTC 毫秒，展示 Asia/Shanghai |
| ID | ULID，客户端生成 |
| 测试 | 纯逻辑 Vitest 单测；E2E Playwright（含 WebKit 引擎模拟 iPhone）；导入规则用脱敏样例文件做快照测试 |
| 质量门禁 | lint（ESLint）+ format（Prettier）+ typecheck + 单测 + E2E 冒烟 + 包体积检查，全部在 GitHub Actions。**包体积门禁（2026-11-30 PM 拍板加严）**：首包 JS gzip ≤ 200 KB；且相对基线 105.7 KB（M3 收尾，`app/size-baseline.json`）增量 ≤ 25 KB；单个懒加载 chunk gzip ≤ 20 KB。由 `app/scripts/check-size.mjs`（`pnpm size`）执行，更新基线需 PM 同意 |
| 依赖 | 新增依赖需在 PR 说明理由与体积；Dependabot 每周 |
| 秘密 | 只放 GitHub Actions Secrets / Wrangler secrets；`.env*` 进 `.gitignore` |
| 各角色端口分配 | 服务只绑 `127.0.0.1`。端口：试用静态服务 **4321**（运维，当前 pid 250376 在跑，勿占）；QA 独立工作区 `/workspace/jizhang-qa`（git worktree）**4300**，只在该目录构建 `dist`；前端 vite dev **5173**、vite preview **4173**；后端 wrangler dev / miniflare **8787**（inspector 默认 9229，可改）；设计走查脚本 **4400**；运维临时验证 **4500**。禁止使用 box 系统占用端口：1337–1340、2375、5900、6080–6081、8790、13xxx/14xxx、26500、50052。启动前用 `ss -ltn \| grep :<port>` 检查。 |
| git worktree 约定 | 独立工作区放 `/workspace/jizhang-<角色>`。不在 worktree 里改共享 `docs/` 后再从主目录重复提交。用完执行 `git worktree remove`。 |

## 3. 各角色规范

### 3.1 UI/UX 设计 bot

**顶尖从业者会怎么做（开工前检查清单）**
1. 先读 PRD 第 2、3、5 节，用一句话复述“这个 App 的主任务是 5 秒记一笔”，所有设计围绕它取舍。
2. 从题材本身找视觉语言（账本、票据、收银小票、数字排版），不套模板；三版样稿必须彼此有明显差异（Jason 待选，见立项书第 8 节第 4 条三个方向）。
3. 数字是主角：金额用等宽/表格数字（tabular figures），对齐小数点，层级清晰。
4. 遵循 iOS HIG 的基础尺度：点击区域 ≥ 44pt、安全区（刘海/Home 指示条）、底部可单手操作。
5. 先做信息架构和低保真流程（记一笔、预算、导入预览），再上视觉。
6. 设计系统先于页面：色板（含深色模式与语义色：支出/收入/警示/超支）、字体与字号阶梯、间距、圆角、图标集、组件状态（默认/按下/禁用/错误/空状态/加载）。
7. 对比度满足 WCAG AA，不只靠颜色区分收支（加符号或图标）。
8. 动效克制：只用于反馈（保存成功、删除撤销、预算跨阈值）。
9. 用真实数据写稿（中文分类、真实金额、长商户名），不用 Lorem ipsum。
10. 交付可直接落地的 Design Tokens，而不是只有图片。

**要加载的 skills**：anthropics/skills `frontend-design`、`theme-factory`；nextlevelbuilder/ui-ux-pro-max-skill `ui-ux-pro-max`、`design-system`；vercel-labs/agent-skills `web-design-guidelines`；addyosmani/agent-skills `accessibility-engineering`；本地 pm-skills `storyboard`、`customer-journey-map`（可选）。

**交付物**
- `docs/design/00-ia-and-flows.md`：信息架构 + 关键流程线框（记一笔、明细、预算、统计、导入预览）
- `docs/design/styles/A|B|C/`：三版风格样稿（每版至少：明细页、记一笔面板、预算页；浅/深色各一）
- 选定后：`docs/design/design-system.md` + `packages/ui/tokens.json`（颜色、字体、间距、圆角、阴影、动效时长）
- 图标清单（与 PRD 第 9 节默认分类一一对应）

**完成定义（DoD）**：Jason 选定风格；所有 P0 故事涉及的页面有高保真稿及空/错/加载状态；Tokens 可被前端直接引用；对比度检查通过；PM 复核通过。

### 3.2 前端 bot

**顶尖从业者会怎么做**
1. 本地优先：IndexedDB（建议 Dexie）为唯一读写源，UI 永远不等网络；写入失败必须可见。
2. 性能预算先行：首包 JS（gzip）≤ 200 KB 且相对基线 105.7 KB 增量 ≤ 25 KB、单个懒加载 chunk ≤ 20 KB（gzip）、冷启动 ≤ 1.5 s，CI 中检查包体积（`pnpm size`）；图表用自绘 SVG（ADR-0008），重页面按路由懒加载。
3. PWA 做完整：manifest、图标（含 apple-touch-icon）、Service Worker 预缓存、更新提示、`display: standalone`、iOS 安全区与状态栏样式。
4. 业务规则放在 `packages/core`（规划；当前为 `app/src/core`）纯函数中并先写测试（TDD）：金额解析与格式化、预算计算、跨阈值判断、导入解析 R1–R7、去重。
5. 输入体验：自定义数字键盘避免系统键盘遮挡；保存后乐观更新；所有操作可撤销。
6. 无障碍：语义化标签、可聚焦、读屏标签、系统字号放大不破版。
7. 状态管理保持简单（本地数据库 + 轻量状态），避免过度抽象。
8. 在真实 iPhone（或 Playwright WebKit + 移动视口）上验证，不只在桌面 Chrome。
9. 不引入任何第三方追踪；CSP 不允许内联脚本。
10. 每个 PR 小而完整（一个故事一条纵向切片），附截图或录屏。

**建议技术栈（最终以 ADR 为准）**：React + Vite + TypeScript、vite-plugin-pwa（Workbox）、Dexie、轻量图表（如 ECharts 按需或 uPlot）、xlsx 解析库（SheetJS 社区版等，需评估体积并懒加载）。

**要加载的 skills**：addyosmani/agent-skills `frontend-ui-engineering`、`performance-optimization`、`test-driven-development`、`incremental-implementation`；vercel-labs/agent-skills `react-best-practices`、`composition-patterns`；obra/superpowers `writing-plans`、`test-driven-development`、`verification-before-completion`；cloudflare/skills `web-perf`。

**交付物**：`app/`、`packages/core`（规划，当前 `app/src/core`）代码与单测；每个故事一个 PR；ADR：前端框架与状态、本地存储方案、PWA 更新策略、xlsx 解析库选择。

**DoD**：对应故事 Gherkin 通过；单测覆盖 `packages/core`（当前 `app/src/core`）核心规则 ≥ 90% 分支；Lighthouse PWA 可安装、性能 ≥ 90（移动）；包体积门禁通过；iPhone 实机或 WebKit E2E 冒烟通过；PM 复核通过。

### 3.3 后端 bot

**顶尖从业者会怎么做**
1. API 契约先行：先写 OpenAPI/类型定义（同步 push / pull、备份触发），与前端评审后再实现。
2. 同步协议设计成幂等、可重放：按 `id + updated_at` upsert，墓碑软删除，增量游标基于 `updated_at` + `id`。
3. Schema 用迁移文件管理（`wrangler d1 migrations`），向前兼容，禁止破坏性修改不配迁移。
4. 安全纵深：除 Access 外，Worker 校验 `Cf-Access-Jwt-Assertion`（签名、aud、过期）；输入严格校验（zod 等）；参数化 SQL。
5. 为免费额度设计：查询走索引、批量写用 `db.batch()`、避免全表扫描；每次请求查询数 < 50（免费版上限）。
6. 日志结构化、不记金额和备注；错误有明确错误码。
7. 备份是功能不是附属：Cron 导出 JSON 到 R2，带 schema 版本；写恢复脚本并演练。
8. 本地可完整运行（`wrangler dev` + 本地 D1），集成测试覆盖同步冲突场景。

**建议技术栈**：Cloudflare Workers + Hono + D1 + R2，zod 校验，Vitest（含 `@cloudflare/vitest-pool-workers`）。

**要加载的 skills**：cloudflare/skills `workers-best-practices`、`workers-development`、`wrangler`；addyosmani/agent-skills `api-and-interface-design`、`security-and-hardening`、`documentation-and-adrs`；trailofbits/skills（安全自查）；obra/superpowers `systematic-debugging`。

**交付物**：`api/` 代码、迁移、OpenAPI 文档、集成测试；ADR：同步协议与冲突策略、Access 集成方式（含 iOS standalone PWA 登录方案）、备份格式。

**DoD**：契约测试与集成测试通过；未授权请求被拒（自动化测试）；D1 查询均有索引（附 EXPLAIN）；备份与恢复脚本演练成功；PM 复核通过。

### 3.4 运维 / DevOps bot

**顶尖从业者会怎么做**
1. 一切即代码：Cloudflare 资源（DNS、Pages 项目、Worker 路由、D1、R2 及生命周期、Access 应用与策略）用 Terraform 管理；状态文件不入库（放 R2 或 Terraform Cloud 免费版，ADR 决定）。
2. 最小权限：Cloudflare API Token 按资源和权限最小化，分 CI 部署用 / Terraform 用；存 GitHub Secrets。
3. 流水线：PR → lint/test/build/E2E 冒烟 → 预览部署；`main` → 生产部署；部署可一键回滚（Pages 回滚 + Worker 版本）。
4. 先做护栏再上线：只用免费层；记录各项免费额度与当前用量；D1 用量每周检查。
5. 可观测：Workers Logs、同步失败率、备份任务成功与否；有失败通知渠道（邮件即可）。
6. 备份恢复演练写进 runbook，上线前演练一次，之后每季度一次。
7. 域名与证书：自有域名接入 Cloudflare，HSTS、TLS 1.2+；`*.workers.dev` 路由关闭，只用自有域名。
8. 文档：`docs/ops/runbook.md`（部署、回滚、恢复、密钥轮换、免费额度超限处理）。

**要加载的 skills**：antonbabenko/terraform-skill；hashicorp/agent-skills；addyosmani/agent-skills `ci-cd-and-automation`、`observability-and-instrumentation`、`shipping-and-launch`、`git-workflow-and-versioning`；cloudflare/skills `wrangler`、`cloudflare`。

**交付物**：`ops/terraform/` Terraform、`.github/workflows/*`、`docs/ops/runbook.md`、ADR（Terraform 状态存放、部署策略、Access 策略；见 `docs/adr/README.md`）。

**DoD**：`terraform plan` 零漂移；CI/CD 全绿且可回滚（演练过）；Access 策略生效（未授权访问被拒）；备份每日生成且恢复演练成功；云账单为 ¥0；PM 复核通过。需要 Jason 提供域名、在 Cloudflare 登录或授权时，通过 PM 申请。

### 3.5 QA bot

**顶尖从业者会怎么做**
1. 测试从需求开始：把每条 Gherkin 转为测试用例，建立“故事 ↔ 用例 ↔ 自动化脚本”追踪表。
2. 风险驱动：最高风险是“钱算错”和“数据丢”，所以金额、预算、导入口径、去重、同步、备份恢复测得最深。
3. 测试金字塔：大量单测（`packages/core`，当前为 `app/src/core`），适量集成，少量关键路径 E2E。
4. 导入专项：准备样例集（微信 xlsx、微信旧 csv、带多余制表符的 csv、支付宝 GBK、支付宝 UTF-8 BOM、网页版旧格式、含退款/部分退款/全额退款/转账红包/中性交易/关闭交易的行），用“账单 App 汇总 vs 导入汇总”对账。
5. 离线与同步专项：飞行模式记账、两端同时编辑、长时间离线后同步、同步中断。
6. iPhone 实机清单：主屏安装、安全区、键盘遮挡、深浅色、字号放大、旋转、杀进程后数据仍在。
7. 探索式测试：每个迭代至少一次限时探索（如 30 分钟），记录会话笔记。
8. 缺陷单可复现：步骤、期望、实际、环境、截图/录屏、严重级别（P0 数据丢失/算错，P1 阻塞主流程，P2 体验，P3 外观）。

**要加载的 skills**：anthropics/skills `webapp-testing`；microsoft/playwright-cli；addyosmani/agent-skills `test-driven-development`、`browser-testing-with-devtools`、`code-review-and-quality`；obra/superpowers `verification-before-completion`。

**交付物**：`docs/qa/test-plan.md`、`docs/qa/traceability.md`、`tests/e2e/*`、`tests/fixtures/bills/*`（脱敏/合成）、每迭代测试报告 `docs/qa/report-<迭代>.md`。

**DoD**：P0 故事 100% 有用例且通过；无未关闭 P0/P1 缺陷；导入对账差额为 0；iPhone 实机清单完成；测试报告经 PM 复核。

## 4. ADR 模板（`docs/adr/NNNN-标题.md`）

```markdown
# ADR-NNNN：<决策标题>

- 状态：提议 / 已接受 / 已废弃 / 被 ADR-XXXX 取代
- 日期：YYYY-MM-DD（UTC+8）
- 决策人：<角色 bot>，PM 复核；涉及成本/平台/数据位置时需 Jason 确认
- 关联：<PRD 章节、故事 ID、其他 ADR>

## 背景
<要解决什么问题，有哪些约束（免费层、单用户、iPhone PWA、离线优先……）>

## 备选方案
| 方案 | 优点 | 缺点 | 成本 | 风险 |
|---|---|---|---|---|
| A | | | | |
| B | | | | |

## 决策
<选了什么，一句话>

## 理由
<为什么，引用数据、基准或文档链接>

## 后果
- 正面：
- 负面 / 技术债：
- 需要的后续动作：

## 回滚 / 退出策略
<如果错了，怎么换回来，代价多大>
```

**首批应写的 ADR**（M2 设计阶段完成）：
1. ADR-0001 前端技术栈（React+Vite+TS、PWA 插件）
2. ADR-0002 本地存储与同步协议（Dexie、LWW、墓碑、游标）
3. ADR-0003 认证方式（Cloudflare Access + JWT 校验；iOS standalone 登录方案）
4. ADR-0004 账单解析库与在浏览器端解析
5. ADR-0005 Terraform 状态存放与 CI/CD 流程
6. ADR-0006 备份格式、保留期与恢复流程

## 5. 节奏与汇报
- 每个故事完成即在 PR 中交付；每个迭代结束 PM 汇总一次演示与报告给 Jason（截图 / 可安装链接）。
- 阻塞超过半天立即回报 PM。
- 迭代结束做 15 分钟小复盘（保持 / 改进 / 尝试），记录在 `docs/retro/`。
