# M3 试用版测试计划（独立验收）

> 版本：M3 试用版 0.3.0（开工基线 `app` 提交 `2de3672`；monorepo 合并后终轮在根仓库 `3467817` 的 `app/` 上单独构建复测）｜ 作者：QA bot ｜ 日期：2026-11-30（UTC+8）｜ 派单：PM bot
> 依据：`docs/03-user-stories.md`（US-01～US-07 Gherkin）、`docs/02-prd.md`（非功能需求）、`design/design-system.md`、`docs/05-m3-trial-guide.md`、`docs/04-team-playbook.md` §3.5
> 产出：本计划 → 执行 → `docs/07-m3-test-report.md`；证据 `docs/qa-evidence/m3/`

## 0. 顶尖 QA 会怎么做（检查清单）及本次如何做到

| # | 顶尖 QA 的做法 | 本次怎么做 |
|---|---|---|
| 1 | **测试从需求开始**，每条 Gherkin 都有用例，建“故事 ↔ 用例 ↔ 脚本”追踪表 | 第 5 节用例矩阵逐条映射 US-01～07 的 Given/When/Then，每条用例标注自动化脚本路径 |
| 2 | **风险驱动**：本 App 最高风险是“钱算错”和“数据丢” | 金额算式边界（空/0/负/超长/多小数点/两位以上小数/浮点误差）、整数分校验、持久化、离线、导出导入往返对账测得最深 |
| 3 | **独立复验，不信二手结论** | 开发自带的单测和 E2E 先原样重跑记录结果数；再用 QA 自己写的新用例覆盖开发没测的分支（双击、坏文件、浏览器重启等） |
| 4 | **测试金字塔** | 纯逻辑补 Vitest（`money`、`backup`）；关键路径用 Playwright E2E；不可自动化的（真机主屏安装、安全区、手感）列为手动/试用观察项 |
| 5 | **在目标引擎上测** | Playwright **WebKit** + iPhone SE / 13 / 15 Pro Max 三种尺寸；离线在 WebKit 先试，WebKit 不支持时用 Chromium 作补充并注明差异 |
| 6 | **非功能可量化** | axe-core 扫描、逐元素计算对比度、`boundingBox` 统计 44×44 热区、gzip 首包体积对照 PRD 预算 200 KB |
| 7 | **探索式测试** | 限时 30 分钟探索：快速连点、物理键盘、长文本、跨天/月边界、坏 JSON，会话笔记写进报告 |
| 8 | **缺陷可复现** | 每个缺陷给编号 BUG-M3-NN、严重级别、环境、步骤、期望、实际、证据路径（截图或测试输出） |
| 9 | **数据安全与不可逆操作** | 只用合成数据（金额、备注均为虚构）；不碰 Jason 真实账单；不改业务代码；不 `git push`；只本地提交测试文件 |
| 10 | **给出可决策的结论** | 报告开头给“能否放行试用”的明确结论和前提条件，不只罗列结果 |

## 1. 测试范围

**在范围内**：US-01 安装到主屏（可自动化部分：manifest、iOS meta、图标、启动屏）、US-02 离线、US-03 记支出（含金额校验）、US-04 记收入、US-05 常用分类置顶、US-06 按日流水、US-07 本月合计卡；以及试用指南承诺的附带功能：算式键盘、再记、删除 + 5 秒撤销、导出 JSON/CSV、从 JSON 恢复（合并）、持久存储申请。非功能：离线、持久化、无障碍（对比度、热区、axe）、首包体积、CSP 无报错。

**不在范围内**：迭代 1/2 故事（编辑、月份切换、预算、统计、导入账单、同步、门禁、备份 Cron）；真机主屏安装与安全区实测（需 Jason 的 iPhone，列入试用观察项）；Lighthouse 冷启动（box 上不代表 iPhone 性能，只做参考）。

## 2. 策略
1. 基线：原样运行 `pnpm test`（Vitest）、`pnpm build && pnpm size`、`pnpm test:e2e`（Playwright），记录命令与通过数。
2. 新增 QA 自动化（只新增测试文件/配置，不改业务代码）：
   - `src/core/__tests__/money.qa.test.ts`：金额算式边界、整数分、键盘输入规则。
   - `src/__tests__/backup.qa.test.ts`：导出导入往返对账、重复导入、坏文件、字段非法。
   - `tests/qa/*.spec.ts` + `playwright.qa.config.ts`：Gherkin 逐条 E2E、多尺寸截图、离线、浏览器重启后持久化、导出导入 UI 往返、axe、对比度、热区、快速连点。
3. 手动/探索：限时 30 分钟，记录笔记。
4. 严重级别评定后写报告；P0/P1 缺陷回报 PM。

## 3. 环境
| 项 | 值 |
|---|---|
| 机器 | 共享 box（Linux x86_64），Node 24.22.1，pnpm 10.34.6 |
| 被测构建 | 基线：`pnpm build` 产物 `app/dist`，`vite preview` 于 `http://127.0.0.1:4173`（与开发 E2E 一致）。终轮：`git archive HEAD app` 解到 `/tmp/qa-build` 单独构建，`vite preview` 于 `:4174`，通过 `QA_BASE_URL` 指过去，避免共享 box 上其他人正在改的工作区代码混进来 |
| 引擎 | Playwright 1.65 WebKit（最接近 iOS Safari）；Chromium（Google Chrome）仅用于 WebKit 不支持的 SW 离线场景 |
| 设备描述 | iPhone SE（3rd gen）375×667 @2x；iPhone 13 390×844 @3x；iPhone 15 Pro Max 430×932 @3x（Playwright `devices`），`isMobile`、`hasTouch` 开启 |
| 区域 | `locale: zh-CN`，`timezoneId: Asia/Shanghai`；需要固定时间的用例用 `page.clock.setFixedTime('2026-11-30T12:30:00+08:00')` |
| 工具 | Vitest 5、fake-indexeddb、@axe-core/playwright（新增 devDependency，用于 WCAG 自动扫描） |
| 数据 | 全部为合成数据（`tests/qa/fixtures/`、用例内生成） |

## 4. 严重级别定义
| 级别 | 含义 | 本项目举例 | 放行影响 |
|---|---|---|---|
| **P0 阻断** | 数据丢失、钱算错、主流程完全不可用、无法安装/打开 | 保存后刷新记录消失；金额存成浮点或合计错误；离线打不开 | 必须修复才能放行 |
| **P1 严重** | 主流程受阻或结果不可信，但有绕行办法 | 一次操作产生重复记录；导入坏文件写入非法数据；某尺寸下“完成”键被遮挡 | 原则上修复后放行；PM 可带条件放行并告知 Jason |
| **P2 一般** | 体验或规范偏差，不影响数据正确 | 热区 < 44pt；对比度不达标；错误提示为英文技术信息 | 可放行，迭代 1 修复 |
| **P3 轻微** | 外观、文案、细节 | 对齐、措辞 | 可放行，排期修复 |

（与团队规范 §3.5 第 8 条一致：P0 数据丢失/算错，P1 阻塞主流程，P2 体验，P3 外观。）

## 5. 用例矩阵（故事 ↔ 用例 ↔ 脚本）

| 用例 | 故事 / Gherkin 场景 | Given | When | Then（判定） | 方式 / 脚本 |
|---|---|---|---|---|---|
| TC-01-1 | US-01 从主屏图标启动 | manifest 含名称、图标、standalone、主题色 | 请求 manifest、检查 iOS meta | name=记账、display=standalone、theme_color、192/512 图标、apple-touch-icon、≥6 张启动屏均可访问 | 自动：`tests/qa/us-gherkin.spec.ts` |
| TC-01-2 | US-01 | 同上 | 以 `display-mode: standalone` 打开 `/` | 直接进入明细页（h1 “十一月”） | 自动（模拟）+ 真机手动（试用观察项） |
| TC-02-1 | US-02 飞行模式下记一笔 | 曾联网打开、SW 已接管 | `setOffline(true)` → 刷新 → 记 ¥35 → 刷新 | 正常加载、记录在流水、刷新后仍在 | 自动：`tests/qa/offline.spec.ts`（WebKit 先试，Chromium 补充） |
| TC-02-2 | US-02 重启 App | 离线已记一笔 | 关闭浏览器上下文，离线重新打开 | 记录仍在 | 自动：`tests/qa/offline.spec.ts`（持久化上下文） |
| TC-03-1 | US-03 三步记账 | 任意 Tab，默认支出、时间=现在 | 点 ＋ → 35 → 点“餐饮” | ¥35.00 餐饮支出保存、面板关闭、在顶部、≤3 次点击 | 自动：`tests/qa/us-gherkin.spec.ts`（从“我的”Tab 发起） |
| TC-03-2 | US-03 备注：金额校验 | 面板打开 | 空、0、5−5、超上限 | “完成”不可用、有中文提示 | 自动 E2E + 单测 |
| TC-03-3 | US-03 风险：重复保存 | 面板打开、金额合法 | 快速双击分类 / “完成” | 只保存 1 条 | 自动：`tests/qa/explore.spec.ts` |
| TC-04-1 | US-04 切换收入 | 面板打开，收入分类为默认 | 切到收入 → 100 → 点“报销” | ¥100.00 报销收入，收入样式（+、朱红） | 自动：`tests/qa/us-gherkin.spec.ts` |
| TC-05-1 | US-05 按使用频次排序 | 近 30 天 10 笔交通、5 笔餐饮（合成导入） | 打开面板 | 第 1 交通、第 2 餐饮 | 自动：`tests/qa/us-gherkin.spec.ts` |
| TC-05-2 | US-05 边界 | 31 天前大量“娱乐” | 打开面板 | 31 天前不计入 | 自动 |
| TC-06-1 | US-06 按日分组 | 11-29 有 ¥20、¥15；11-30 有 ¥35 | 打开明细 | “11月30日 周一 支出 ¥35.00”“11月29日 周日 支出 ¥35.00”，组内时间倒序 | 自动：`tests/qa/us-gherkin.spec.ts` |
| TC-07-1 | US-07 本月合计 | 本月支出 ¥1,234.50、收入 ¥100.00 | 打开明细 | 支出 ¥1,234.50、收入 ¥100.00、结余 −¥1,134.50 | 自动：`tests/qa/us-gherkin.spec.ts` |
| TC-AMT-* | US-03/FR-1.2 金额算式边界 | — | 空、0、负数、超长、多小数点、>2 位小数、1+2.5、0.1+0.2、除零 | 整数分、无浮点误差、非法不可保存 | 单测 `money.qa.test.ts` + E2E |
| TC-PER-1 | 持久化（试用指南 §4-3） | 已记 3 笔 | 刷新；关闭浏览器再启动（同一用户数据目录） | 数据仍在 | 自动：`tests/qa/persistence.spec.ts` |
| TC-BAK-* | 导出导入（试用指南 §0） | 合成 N 条 | 导出 JSON → 新设备导入 → 再导入一次 → 导入坏文件 | 条数、金额合计一致；重复导入不重复；坏文件不写入、提示可懂 | 单测 `backup.qa.test.ts` + E2E `tests/qa/backup.spec.ts` |
| TC-A11Y-1 | PRD 可访问性 | 明细、记一笔、操作单、我的 | axe 扫描（wcag2a/aa） | 无 serious/critical | 自动：`tests/qa/a11y.spec.ts` |
| TC-A11Y-2 | 对比度 | 同上 | 逐个可见文字元素计算前景/背景对比度 | 正文 ≥4.5:1，大字 ≥3:1 | 自动 |
| TC-A11Y-3 | 热区 | 同上 | 统计所有可点元素 `boundingBox` | ≥44×44，列出不达标 | 自动 |
| TC-UI-1 | 多尺寸布局 | SE / 13 / 15 Pro Max | 各页面截图、检查横向溢出、键盘与“完成”可见 | 无横向滚动、无遮挡 | 自动截图 `docs/qa-evidence/m3/` |
| TC-EXP-0～3 | 导出（PM 追加）：WebKit 下 NotAllowedError 风险 | 5 / 5000 条合成记录 | 点“导出 JSON / CSV” | 代码审查：share 是否在 await 之后调用；探针记录调用时刻的 `navigator.userActivation.isActive` 与距点击的耗时；做不到就写实机确认步骤 | 自动：`tests/qa/export-activation.spec.ts` + 代码审查 + 实机清单 |
| TC-PERF-1 | PRD 性能 | 生产构建 | gzip 统计首包 JS/CSS | JS ≤200 KB（PRD §8） | 命令 `pnpm size` + 本计划脚本 |

## 6. 进入 / 退出准则
**进入**：代码已提交（`2de3672`），`pnpm build` 成功，开发自测 E2E 可运行，PM 已派单。

**退出（判定“可放行试用”）**：
1. US-01～07 中 P0 故事的 Gherkin 场景全部通过（真机项允许为“试用观察项”）；
2. 无未关闭的 P0 缺陷；P1 缺陷有明确绕行办法且 PM 知情；
3. 金额边界、持久化、离线、导出导入往返全部通过；
4. 首包 JS gzip ≤ 200 KB；
5. 报告写完，缺陷可复现，证据可查。
