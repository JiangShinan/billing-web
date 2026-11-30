# 记账 App 立项方案（Project Charter）v0.1

> 状态：v0.2 已批准（2026-11-30 Jason 拍板，见第 0 节） ｜ 日期：2026-11-30（UTC+8）｜ 负责人：PM/项目经理 bot ｜ 干系人：Jason（唯一用户、出资人、验收人）
> 方法依据：本地 pm-skills（problem-statement、proto-persona、jobs-to-be-done、press-release、pol-probe、prioritization-advisor、roadmap-planning、agent-orchestration-advisor），全部只读参考，副本在 `/workspace/jizhang/pm-skills`。

---

## 0. 决策记录（2026-11-30 10:25 UTC+8，Jason 拍板）

| # | 议题 | 决定 | 影响 |
|---|---|---|---|
| D1 | 平台形态 | **PWA**（iPhone 主屏 + Mac 浏览器），M3 试用版验证手感 | 不需要 Apple 开发者账号 |
| D2 | 云平台 | **Cloudflare 免费层**（Pages + Workers + D1 + R2 + Access） | 月成本目标 ¥0 |
| D3 | 记账方式 | **单式记账**（收/支 + 分类），可选“支付渠道”标签，不做账户余额/转账 | 数据模型简化 |
| D4 | 预算 | **月预算进入 MVP**：总预算 + 可选分类预算 + 超支提示 | 从 Should 升为 Must |
| D5 | 账单导入 | **微信 / 支付宝账单导入进入 MVP** | 从 Later 升为 Must（迭代 2） |
| D6 | 多币种 | **不做**，固定人民币 | — |
| D7 | 每晚提醒 | **不做** | 不需要 Web Push |
| D8 | 域名 | Jason 自有域名（名称待告知） | 用于绕开 `*.workers.dev` 访问问题 |
| D9 | 代码与 CI | **GitHub 私有仓库 + GitHub Actions** | — |
| D10 | 美术风格 | 设计 bot 出三版样稿后再选（候选方向见第 8 节第 4 条） | M2 设计阶段决定 |

PM 自行决定的事项（可推翻）：金额以“分”为整数存储；时区固定 Asia/Shanghai；预算按自然月（每月 1 日起）；账单在浏览器本地解析、原始文件不上传服务器；分类为一级分类（不做二级）。

---

## 1. 产品愿景与个人痛点假设

**愿景（一句话）**：一个只属于我自己、3 秒记完一笔、数据完全在我手里、几乎零成本运行的记账工具。

**新闻稿式表述（Working Backwards，简版）**
> Jason 以前用的记账 App 广告多、要会员、数据锁在别人的服务器里，记几天就放弃。现在他打开 iPhone 主屏上的「记账」图标，点金额、选分类，一笔就记完了，没网也能记。月底看一眼饼图就知道钱花在哪，数据每天自动备份到他自己的云存储，随时能导出 CSV。

**痛点假设（都是假设，需 Jason 确认，标 [A] = Assumption）**

| # | 假设痛点 | 对应设计原则 |
|---|---|---|
| P1 [A] | 记一笔步骤太多，坚持不下去（记账失败第一原因是“懒得记”） | 记一笔 ≤ 3 次点击 / ≤ 5 秒；默认今天、默认上次账户、常用分类置顶 |
| P2 [A] | 商业 App 广告、会员、社交功能多，体验很杂 | 只做自用需要的功能，不做社区、理财推荐 |
| P3 [A] | 担心隐私，不想把流水交给第三方 | 数据只在自己设备和自己的云账号里；可一键导出；端到端可迁移 |
| P4 [A] | 月底不知道钱花哪了 | 月度分类汇总 + 趋势，一屏看完 |
| P5 [A] | 微信/支付宝账单分散，补记麻烦 | “以后”阶段：导入微信/支付宝导出账单 CSV |

**JTBD**：当我刚付完钱时，我想马上随手记下来，这样月底能看清钱花哪了、要不要收一收。

**成功标准（个人项目也要可衡量）**
- 连续使用 ≥ 30 天，记账天数覆盖率 ≥ 80%
- 单笔记录中位耗时 ≤ 5 秒（自测）
- 云成本 ≤ ¥10/月（目标 ¥0）
- 零数据丢失：任意时刻能从备份恢复到 24 小时内的状态

---

## 2. MVP 功能范围（MoSCoW）

### Must（MVP 必须有，v1.0）——已按第 0 节更新：新增月预算、账单导入；多币种、提醒移入 Won't
1. **快速记一笔**：金额（自定义数字键盘）、收/支、分类、日期（默认今天）、备注（可选）、账户（可选，默认上次）
2. **流水列表**：按日分组，显示当日合计；编辑 / 删除（软删除，可撤销）
3. **分类管理**：预置一套中文常用分类（餐饮、交通、购物、居住、娱乐、医疗、人情等），可增删改、排序、图标
4. **月度统计**：本月收入 / 支出 / 结余，分类占比（环形图），按日柱状图
5. **离线可用**：没网也能记，有网自动同步（local-first）
6. **数据导出**：一键导出 CSV / JSON
7. **自动备份**：每日备份到自己的云存储，保留 30 天，可恢复
8. **访问保护**：只有 Jason 能访问（不自建账号系统，见技术选型）
9. **月预算**：总预算 + 可选分类预算，超支提示（D4）
10. **微信 / 支付宝账单导入**：去重、自动分类、退款/转账/不计收支处理（D5）

### Should（v1.1，MVP 稳定后 2~4 周内）
- 多账户（现金、银行卡、信用卡、微信、支付宝）及余额
- 搜索与筛选（按分类 / 备注 / 金额区间 / 时间）
- 周期账单（房租、订阅自动生成）
- 年度报表、同比环比
- 深色模式

### Could / Later（以后再议）
- 导入银行 / 信用卡账单
- 标签、照片小票
- iOS 快捷指令 / Siri “记一笔”；Apple Pay 交易自动化触发记账
- 自然语言/AI 记账（“午饭 35 微信”自动解析）
- Mac 桌面小组件、家庭共享账本

### Won't（本阶段明确不做）
- 多用户注册、社交、理财推荐、广告
- 购买/租用服务器（EC2、VPS、轻量服务器等）
- 上架 App Store
- 多币种（D6）、每晚记账提醒推送（D7）

---

## 3. 平台形态候选与推荐

前提：只自用，Jason 是 iPhone + Mac 用户，运维背景，熟悉 Web/云。

| 方案 | 优点 | 缺点 | 成本 | 评分 |
|---|---|---|---|---|
| **A. PWA（React + TS，加到 iPhone 主屏）** | 一套代码同时跑 iPhone / Mac / 任意浏览器；无需 Apple 开发者账号；迭代就是部署，CI/CD 最顺；主屏安装后可离线、可全屏、iOS 16.4+ 支持 Web Push | 原生手感略差；没有原生小组件；Safari 对未安装站点的本地存储可能清理（安装到主屏 + 云同步可规避） | ¥0 | **推荐** |
| B. 原生 SwiftUI（iOS + macOS） | 体验最好，可用 SwiftData/CloudKit、小组件、Siri | 免费签名 7 天过期，长期使用需 Apple Developer ¥688/年；需要 Xcode/Swift 技能；Mac 端需另适配 | ¥688/年 | 次选（v2 可考虑） |
| C. Flutter / React Native（Expo） | 跨平台，接近原生 | 同样需要开发者账号才能长期装 iPhone；多一层框架复杂度，自用收益不大 | ¥688/年 | 不推荐 |
| D. 微信小程序 | 打开方便 | 个人主体能力受限、需审核、数据在腾讯云生态；与“数据自主”原则冲突 | 低 | 不推荐 |

**推荐 A（PWA，local-first）**，理由：零账号成本、发布即更新、天然覆盖 iPhone + Mac；运维出身的 Jason 能完整掌控部署链路。若半年后觉得手感不够，前端数据层与后端 API 可复用，再做 SwiftUI 壳。

---

## 4. 技术选型与成本估算

### 4.1 推荐架构（方案 1：Cloudflare 全家桶）

```
iPhone/Mac (PWA, React+Vite+TS, IndexedDB/Dexie 本地优先)
        │  HTTPS 同步（增量，last-write-wins + 软删除墓碑）
        ▼
Cloudflare Access（零信任门禁，只放行 Jason 的邮箱/Passkey）
        ▼
Cloudflare Pages（静态托管） + Workers（同步 API，Hono）
        ▼
D1（SQLite，主库，Time Travel 7 天 PITR）
        ▼  Cron Trigger 每日导出
R2 或 Jason 自己的 AWS S3（JSON/CSV 备份，保留 30 天）
```

- **认证不自己写**：用 Cloudflare Access（Zero Trust 免费版支持小团队）挡在前面，省掉账号系统，安全性高于自研登录。
- **IaC**：Terraform（cloudflare provider）+ GitHub Actions（wrangler deploy），符合 Jason 的运维习惯。
- 数据量估算：每天 10 笔 × 365 天 ≈ 3,650 行/年，10 年也不到 5 MB。

### 4.2 Serverless 方案对比

| 维度 | 方案 1：Cloudflare（Pages+Workers+D1+Access） | 方案 2：AWS 海外区（S3+CloudFront+Lambda+DynamoDB/ Cognito） | 方案 3：Supabase 免费版 | 方案 4：AWS 中国区 |
|---|---|---|---|---|
| 月成本（自用量级） | **¥0**（D1 免费版：每日 500 万行读 / 10 万行写，5 GB 存储） | ≈ ¥0~5：Lambda 永久免费 100 万次/月，DynamoDB 永久免费 25 GB；新账户另有最高 $200 抵扣金 | ¥0 | 需 ICP 备案才能用自有域名对外提供 Web 服务；免费额度少，月 ¥数十元起 |
| 运维复杂度 | 低，一个 wrangler 工具 | 中（Jason 熟悉，Terraform 现成） | 低 | 高（备案流程重） |
| 认证 | Access 免配码 | Cognito（需写前端登录流程） | 内置 Auth | Cognito 可用性需确认 |
| 数据备份 | D1 Time Travel 7 天 + Cron 导出 | DynamoDB PITR（付费，但量小时近乎 0）+ S3 | **免费版无自动备份**，须自建导出 | 同方案 2 |
| 坑 | `*.workers.dev` 在中国大陆访问常受干扰，必须绑定自定义域名；国内访问速度不稳定 | CloudFront 国内访问也不稳定；Cognito 前端集成较繁 | 一周无活动会自动暂停项目 | 备案周期长、个人项目不划算 |
| 适合度 | **首选** | **强备选**（如果想沿用 AWS 技能栈） | 不推荐（暂停+无备份） | 不推荐（第一阶段） |

**缓解大陆访问风险**：local-first 设计下，记账、查看完全在本地完成，网络只用于同步和备份；同步失败会自动重试，不影响日常使用。

### 4.3 成本预算（第一年）

| 项 | 费用 |
|---|---|
| Cloudflare Workers/Pages/D1/R2/Access 免费层 | ¥0 |
| 自定义域名（可选，强烈建议，用于绕开 workers.dev 访问问题） | ≈ ¥70~100/年 |
| GitHub 私有仓库 + Actions（免费额度） | ¥0 |
| 备份到 AWS S3（可选，<10 MB） | < ¥1/月 |
| **合计** | **≈ ¥100/年以内** |

预算护栏：Cloudflare 免费版超额是“拒绝”而不是“扣费”（D1 自 2026-09-01 起超额直接报错），不会出现意外账单；若选 AWS，部署时即配置 AWS Budgets ¥10 告警。

### 4.4 数据安全与备份（3-2-1 思路）
- 3 份：设备本地 IndexedDB、D1 主库、每日备份文件（R2 或 S3）
- 2 种介质 / 服务商：Cloudflare + （可选）AWS S3
- 1 份异地 / 离线：每月手动导出 CSV 存到 Mac / iCloud Drive
- 传输全程 HTTPS；Access 门禁；API 再校验 Access JWT；备份桶私有、开启版本控制
- 季度做一次恢复演练（运维 bot 负责）

---

## 5. 团队角色 bot 规划

协作模式：Jason ↔ PM bot（唯一接口）→ 各角色 bot。PM 负责拆任务、定验收标准、汇总回报；每个 bot 开工前写一段“该领域顶尖从业者会怎么做”的检查清单，再执行。

| 角色 | 职责 | 主要产出 | 用到的技能 |
|---|---|---|---|
| PM / 项目经理（我） | 立项、需求、优先级、里程碑、验收、复盘 | 立项书、PRD、用户故事、路线图、周报 | 本地 pm-skills：problem-statement、jobs-to-be-done、press-release、prd-development、user-story-mapping、user-story、prioritization-advisor、roadmap-planning、agent-orchestration-advisor |
| UI/UX 设计师 | 信息架构、交互流、视觉风格、设计系统（色板、字体、图标、组件） | 风格提案（3 选 1）、高保真页面、Design Tokens | anthropics/skills `frontend-design`、`theme-factory`；ui-ux-pro-max `design-system`；vercel `web-design-guidelines`；addyosmani `accessibility-engineering` |
| 前端工程师 | PWA、离线存储、同步客户端、图表 | React+Vite+TS 代码、Service Worker | addyosmani `frontend-ui-engineering`、`performance-optimization`；vercel `react-best-practices`；superpowers `test-driven-development` |
| 后端工程师 | 同步 API、数据模型、迁移、备份任务 | Workers(Hono) + D1 schema + Cron | cloudflare/skills `workers-best-practices`、`wrangler`；addyosmani `api-and-interface-design`、`security-and-hardening` |
| 运维 / DevOps | IaC、CI/CD、域名、Access、监控告警、备份恢复演练 | Terraform、GitHub Actions、Runbook | antonbabenko `terraform-skill`、hashicorp/agent-skills；addyosmani `ci-cd-and-automation`、`observability-and-instrumentation`；（备选 AWS）awslabs `aws-serverless` |
| QA 测试 | 测试计划、E2E、离线/同步冲突场景、iPhone Safari 实机清单 | 测试用例、Playwright 脚本、缺陷单 | anthropics `webapp-testing`；microsoft `playwright-cli`；superpowers `verification-before-completion` |
| 安全评审（兼职，可由后端/运维 bot 兼任） | 威胁建模、依赖审计、密钥管理 | 安全检查表 | trailofbits/skills；addyosmani `security-and-hardening` |

工程通用方法：obra/superpowers（brainstorming → writing-plans → TDD → code review → verification），addyosmani `spec-driven-development`、`documentation-and-adrs`（每个关键技术决策写 ADR）。

---

## 6. 生命周期阶段与里程碑

| 阶段 | 内容 | 关键产出 / 关卡 | 预计时长 |
|---|---|---|---|
| M0 立项 | 本文档，确认开放问题 | ✅ Jason 签字确认方向 | 1~2 天 |
| M1 需求 | 用户故事地图、PRD、验收标准（Gherkin） | PRD v1.0 评审通过 | 2~3 天 |
| M2 设计 | 3 个风格方向 → 选 1 → 高保真 + 设计系统；技术架构 ADR、数据模型 | 设计稿与架构评审通过 | 3~5 天 |
| M3 PoL 探针 | 1 天做出“记一笔 + 列表”纯本地 PWA，装到 iPhone 试用 | 验证 PWA 手感是否可接受（不行则转 SwiftUI） | 1~2 天 |
| M4 开发 | 迭代 1：本地记账 + 统计；迭代 2：同步 + 备份 + 导出 | 每个迭代可演示、可装机 | 2~3 周 |
| M5 测试 | 单测 + E2E + 离线/冲突场景 + iPhone 实机清单 | 无 P0/P1 缺陷 | 3~5 天 |
| M6 部署上线 | Terraform 建环境、CI/CD、Access、域名、备份 | v1.0 上线，恢复演练通过 | 1~2 天 |
| M7 运维 | 监控、每周备份检查、依赖更新 | Runbook | 持续 |
| M8 复盘 | 30 天使用数据对照成功标准，决定 v1.1 范围 | 复盘报告 + 新路线图 | 30 天后 |

---

## 7. 风险登记

| 风险 | 可能性 | 影响 | 应对 |
|---|---|---|---|
| iPhone 上 PWA 手感不及原生，弃用 | 中 | 高 | M3 先做 PoL 探针，失败即切 SwiftUI |
| 中国大陆访问 Cloudflare / 海外服务不稳定 | 中 | 中 | local-first；自定义域名；同步失败自动重试 |
| Safari 清理本地数据 | 低 | 高 | 安装到主屏 + 云同步 + 每日备份 |
| 同步冲突导致数据错乱 | 中 | 高 | 单用户场景用 LWW + 软删除 + 变更日志；QA 专项测试 |
| 范围蔓延（AI 记账、导入等过早加入） | 高 | 中 | MoSCoW 冻结 MVP，新需求进 backlog |
| 坚持不下去（产品本身的风险） | 中 | 高 | 极简记账流程；可选每晚 21:00 Web Push 提醒 |
| 免费额度政策变化 | 低 | 低 | 数据可导出，架构可迁到 AWS（方案 2） |

---

## 8. 开放问题（原始版本，已于 2026-11-30 决议，结论见第 0 节；仅“域名名称”“美术风格”仍待定）

1. **平台形态**：同意 PWA（加到 iPhone 主屏 + Mac 浏览器）先行吗？还是一开始就要原生 iOS（需 ¥688/年开发者账号）？
2. **数据存放与云平台**：首选 Cloudflare（¥0、最简单），还是沿用你熟悉的 AWS 海外区（Lambda+DynamoDB，接近 ¥0，Terraform 更顺手）？是否接受数据存在海外？要不要额外备份到你自己的 AWS S3？
3. **记账方式**：单式流水记账（收/支 + 分类，最快）还是要账户余额 / 转账 / 信用卡还款（复式）？MVP 推荐单式 + 可选账户。
4. **美术风格方向**（三选一，或混搭）：
   - **A. 「纸本手账」**：米白纸张底色、墨黑文字、朱红点缀，衬线中文标题（如思源宋体），像一本安静的手写账簿；温暖、耐看、有仪式感。
   - **B. 「终端极客」**：深色为主，等宽数字（JetBrains Mono），绿色/琥珀色强调，金额像终端输出一样对齐；契合运维身份，信息密度高。
   - **C. 「iOS 原生质感」**：遵循 Apple HIG，SF 字体、毛玻璃、大圆角卡片、系统色分类图标，自动深浅色；最“像原生 App”，学习成本为零。
5. **预算功能**：MVP 要不要月预算？（当前放在 v1.1）
6. **多币种**：是否经常有外币消费（出差/旅行/海外订阅）？不需要的话固定人民币。
7. **自定义域名**：是否已有域名可用？（强烈建议用于绕开 workers.dev 在大陆的访问问题）
8. **账单导入**：是否希望尽早支持微信/支付宝账单导入？（目前放在 Later）
9. **提醒**：要不要每晚记账提醒推送？
10. **代码仓库**：放 GitHub 私有仓库还是 Cursor Origin？CI 用 GitHub Actions 可以吗？

---

## 附录 A：本地 pm-skills 使用映射

| 阶段 | 用到的本地技能 |
|---|---|
| 立项 / 发现 | problem-statement、problem-framing-canvas、proto-persona、jobs-to-be-done、press-release、lean-ux-canvas、opportunity-solution-tree |
| 验证 | pol-probe、pol-probe-advisor、derisk-measurement-advisor、epic-hypothesis |
| 需求 | prd-development、user-story-mapping、user-story、user-story-splitting、epic-breakdown-advisor |
| 规划 | prioritization-advisor、roadmap-planning、feature-investment-advisor |
| 团队编排 | agent-orchestration-advisor、context-engineering-advisor |
| 体验 | customer-journey-map、storyboard |
| 复盘 / 生命周期 | product-lifecycle-plays、lifecycle-play-advisor（eol-* 系列留到产品退役时） |
| 不适用（面向企业/SaaS/竞品/高管） | saas-*、finance-*、pricing-*、battle-card、competitive-*、company-*、tam-sam-som、porters、pestel、swot、ansoff、*-readiness-advisor、stakeholder-* 等 |

## 附录 B：外部 skills 仓库（已确认存在，2026-11-30 核验）
见 `docs/01-skills-catalog.md`。
