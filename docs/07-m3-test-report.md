# M3 试用版测试报告（独立验收）

> 版本：M3 试用版 0.3.0 ｜ QA bot ｜ 执行时间：2026-11-30 11:12～11:40（UTC+8）
> 被测代码：开工基线 `2de3672`（app 仓库）；终轮复测为根仓库 `3467817` 的 `app/`（`git archive` 后单独构建，排除了工作区里别人还没提交的改动）
> 代码行号以 `3467817`（Prettier 格式化后）为准
> 计划：`docs/06-m3-test-plan.md` ｜ 证据：`docs/qa-evidence/m3/`

## 交付回报
```
结果：完成（含 PM 追加的“导出 NotAllowedError 风险”专项；其中 iOS 实机部分需 Jason 确认）
产出：docs/06-m3-test-plan.md、docs/07-m3-test-report.md、docs/qa-evidence/m3/、app/tests/qa/*、app/playwright.qa.config.ts、
      app/src/core/__tests__/money.qa.test.ts、app/src/__tests__/backup.qa.test.ts
检查清单自评：见第 0 节
验证证据：见第 2 节和第 6 节
风险与待决：见第 7 节
```

## 0. 检查清单自评
| # | 顶尖 QA 的做法 | 自评 | 说明 |
|---|---|---|---|
| 1 | 需求驱动，建追踪表 | ✅ | 第 3 节逐条对应 US-01～07 的 Gherkin，每条写了用例号和脚本 |
| 2 | 风险驱动（钱算错、数据丢） | ✅ | 金额边界单测 40 多条，另跑了约 1.9 万组两两相加，没有浮点误差；持久化、离线、导出导入往返都测了。发现 2 个“钱算错”类缺陷（BUG-M3-01、02） |
| 3 | 独立复验 | ✅ | 开发自带的 Vitest 和 Playwright 原样重跑。QA 新写的用例覆盖了开发没测的分支：连点、坏文件、浏览器重启、WebKit 离线 |
| 4 | 测试金字塔 | ✅ | 单测 69 条（新增）+ E2E 54 条（新增），真机项列成清单 |
| 5 | 在目标引擎上测 | ⚠️ | 用 WebKit 测了三种尺寸，WebKit 离线也测了（结果是可用）。真 iOS Safari 和主屏 standalone 模式在 box 上做不到，列为实机项 |
| 6 | 非功能量化 | ⚠️ | axe、对比度、热区、gzip 体积都量化了。Lighthouse 没跑，因为 box 的性能代表不了 iPhone |
| 7 | 探索式测试 | ✅ | 限时探索，笔记在第 5 节，发现都固化成了用例 |
| 8 | 缺陷可复现 | ✅ | 7 个缺陷，每个都有步骤、期望、实际、证据和代码位置 |
| 9 | 数据安全、不做不可逆操作 | ✅ | 测试数据全部合成（备注带“合成”前缀）；没改业务代码；没 push；只提交 QA 自己的文件；没停其他人起的 4173 预览服务 |
| 10 | 给出可决策结论 | ✅ | 见第 1 节 |

## 1. 总体结论

**有条件放行试用。** 7 条 Gherkin 场景里 6 条通过，0 条失败，1 条需实机（US-01 主屏全屏启动）。核心闭环没有阻断问题：记一笔、收入、常用分类、按日流水、本月合计、离线、持久化、导出再导入对账都正常。没有 P0。有 3 个 P1，各自有绕行办法：

| 条件 | 要求 |
|---|---|
| ① BUG-M3-04 导出（P1，待实机） | 放行前请 Jason 在 iPhone 上按第 6.4 节做 3 分钟确认。**导出是试用期唯一的数据保险**（换链接就靠它）。如果实机复现，导出改法上线前不建议开始 3 天试用 |
| ② BUG-M3-01 连点重复记账（P1） | 告知 Jason：保存后看一眼 toast，多了就点“撤销”。建议前端在迭代 1 第一个 PR 修 |
| ③ BUG-M3-02 恢复不校验字段（P1） | 告知 Jason：只导入 App 自己导出的 JSON，不要手改 |

**计数**

| 维度 | 通过 | 失败 | 未覆盖/需实机 |
|---|---|---|---|
| Gherkin 场景（US-01～07，共 7） | 6 | 0 | 1（US-01 实机部分） |
| 专项检查（共 9 项） | 5（金额边界、持久化、离线、导出导入往返、首包体积） | 3（坏文件处理、热区、axe 标签） | 1（导出手势，需实机） |
| 缺陷 | P0：0 ｜ P1：3（其中 1 个待实机确认）｜ P2：2 ｜ P3：2 | | |

## 2. 执行记录（命令与结果数）

| # | 命令 | 被测 | 结果 |
|---|---|---|---|
| 1 | `pnpm test`（基线，开发原有单测） | `2de3672` | **75/75 通过**（4 个文件） |
| 2 | `pnpm build && node scripts/check-size.mjs` | `2de3672` | 构建成功；首包 JS gzip **105.7 KB / 预算 200 KB** ✅ |
| 3 | `npx playwright test`（基线，开发原有 E2E：WebKit iPhone 14 冒烟 11 条 + Chromium 离线 1 条） | `2de3672` | **12/12 通过** |
| 4 | `npx vitest run`（原有 + QA 新增） | `3467817` | **141 通过 + 3 预期失败**（3 个 `it.fails` 对应 BUG-M3-02、03），共 144；日志 `vitest-run.txt` |
| 5 | `QA_BASE_URL=http://127.0.0.1:4174 npx playwright test -c playwright.qa.config.ts` | `3467817` | 54 条：**51 符合预期**（45 通过 + 6 条 `test.fail` 缺陷用例按预期失败）、**3 条意外失败** = a11y 三个尺寸（BUG-M3-05、06），随后也标成了 `test.fail`。复跑后 a11y 3/3 符合预期。日志 `qa-run.txt`，`qa-results.json` |
| 6 | 首包体积（终轮） | `3467817` | 入口 JS 344.2 KB → gzip **105.7 KB**；CSS 12.1 KB → gzip **3.4 KB**；懒加载 SW 注册 0.6 KB + workbox-window 2.1 KB；子集字体 16.7 KB（woff2）；index.html gzip 1.0 KB；SW 预缓存 20 项 411.8 KiB。日志 `size-run.txt` |

说明：box 是共享机器，11:26 前后有别人在 `app/` 下重新构建过 `dist`（工作区里还有没提交的 `app/src/core/time.ts` 等改动），4173 端口的预览服务也是别人起的。所以终轮改成从提交单独构建、在 4174 端口复测，结论以终轮为准。基线第 1～3 行的结果是在 11:14 工作区干净时取得的。

## 3. 逐故事结果

| 故事 | Gherkin 场景 | 结论 | 用例 / 证据 |
|---|---|---|---|
| US-01 安装到主屏（P0） | 从主屏图标启动 | **前置条件通过；Then 需实机**。manifest（记账、standalone、#F6F1E4、192/512/maskable 图标均可访问）、apple-touch-icon、`apple-mobile-web-app-capable`、`viewport-fit=cover`、11 张启动屏均可访问；打开即明细页。无地址栏全屏、图标显示要在 iPhone 上看 | TC-01-1/2 `tests/qa/us-gherkin.spec.ts`；`*-0-empty.png` |
| US-02 离线可用（P0） | 飞行模式下记一笔 | **通过**。WebKit：SW ready → `setOffline(true)` → 刷新可加载（探测请求确实失败 `TypeError: Load failed`，证明真断网）→ 记 ¥35 → 刷新仍在 → “我的”计数 1。Chromium：离线刷新、记支出和收入、切各 Tab、**关闭整个浏览器后离线重开**，2 条记录和合计都在，子集字体来自缓存 | TC-02-1/2 `offline-webkit.spec.ts`、`offline-chromium.spec.ts`；`iphone13-webkit-offline-*.png`、`chromium-offline-*.png` |
| US-03 快速记支出（P0） | 三步记账 | **通过**。从“我的”Tab 发起：点“记”→35→点“餐饮”，2 次点击；面板关闭；顶部出现 −35.00；IndexedDB 里 `amount_cents=3500`（整数分）、`occurred_at`=当前时间。非法金额（空、0、5−5、超上限）时“完成”不可用，并显示中文提示 | TC-03-1/2、TC-AMT；**相关缺陷 BUG-M3-01（P1）** |
| US-04 记收入（P0） | 切换收入 | **通过**。收入分类为默认 6 个；100 报销 → +100.00，印章和金额是朱红（`.in`），读屏标签以“收入”开头 | TC-04-1 |
| US-05 常用分类置顶（P1） | 按使用频次排序 | **通过**。30 天内 10 交通、5 餐饮、2 购物，31 天前 20 娱乐 → 顺序为 交通、餐饮、购物，且默认选中交通。31 天前的不计入 | TC-05-1/2（合成 `tests/qa/fixtures/us05.json`） |
| US-06 按日流水（P0） | 按日分组 | **通过**。“11月30日 周一 今天 支出 ¥35.00”“11月29日 周日 昨天 支出 ¥35.00”，组内 19:40 排在 12:10 前 | TC-06-1 |
| US-07 本月合计卡（P0） | 显示本月合计 | **通过**。支出 ¥1,234.50、收入 ¥100.00、结余 −¥1,134.50（U+2212）。上月记录和软删除记录不计入 | TC-07-1 |

### 专项结果
| 专项 | 结论 | 要点 |
|---|---|---|
| 金额算式边界 | ✅ | 空→empty；0、0.00、1−1→“金额要大于 0”；负数无法输入（键盘忽略开头的 −，解析器也拒绝 `-5`）；多小数点被键盘忽略（`1..2.3`→1.23）；超过 2 位小数被忽略；整数位上限 7 位；算式总长上限 32 字符；超过 ¥9,999,999.99 提示上限；`1+2.5`=350 分，`0.1+0.2`=30 分，`19.99+0.01`=2000 分；约 1.9 万组两两相加都等于整数分之和。**除零不适用**：只支持 + −，`5/0`、`5*2` 解析为格式错误，键盘上也没有这两个键 |
| 持久化 | ✅ | WebKit 持久化上下文：记 3 笔（12、8.5、0.01）→ 刷新 → **关闭浏览器再启动**，3 条记录和合计 ¥20.51 都在（`iphone13-webkit-after-browser-restart.png`）。iOS 系统清理存储的策略只能实机观察 |
| 导出导入往返 | ✅ | UI 记 5 笔，删 1 笔 → 导出 JSON（文件名 `jizhang-export-20261130.json`，5 条，包含软删除，金额全是整数）→ 新上下文导入“新增 5 条”→ 条数 4、支出 ¥255.49、收入 ¥100.00、结余 −¥155.49，完全一致 → 再导入一次“新增 0 条，更新 0 条”，合计不变。CSV 带 BOM，1+4 行。单测：200 条往返逐字段相等、合计相等 |
| 坏文件 | ❌ | 别的 App 的 JSON：中文提示“不是记账 App 导出的 JSON 文件”✅。非 JSON 文件、缺 id 的行：显示英文技术报错（BUG-M3-03）。字段非法：被原样写入，合计算错（BUG-M3-02） |
| 对比度 | ✅ | 7 个界面状态 × 3 个尺寸，逐个文字元素计算，**没有不达标的**（禁用态和装饰性的 `--ink-3` 按 WCAG 豁免，没计入）。toast 上“撤销”#F08A7E 压在墨底上，错误条朱红字压在 #F3DCD6 上，都达标 |
| 热区 ≥44×44 | ❌ | 见 BUG-M3-05；明细在 `a11y-<设备>.json` 的 `hot` 字段 |
| axe（WCAG 2.1 A/AA） | ❌ | 只有 `label-content-name-mismatch`（serious）一类，见 BUG-M3-06；“我的”和错误条两个状态 0 违规 |
| 多尺寸布局 | ✅ | iPhone SE 375×667、iPhone 13 Safari 视口 390×664、iPhone 15 Pro Max 全屏 430×932：所有页面没有横向溢出；“完成”“再记”和数字键都在视口内（展开“更多”后也在）；200 字备注省略显示，¥1,234,567.00 不撑破布局；超长算式显示 3,703,703.58 不溢出。截图 `*-0..5-*.png`、`*-long-*.png` |
| 首包体积 | ✅ | 105.7 KB / 200 KB（PRD §8、规范 §3.2）。Lighthouse 没跑，冷启动 ≤1.5 s 留给实机试用观察（试用指南 §4 第 2 项） |
| CSP / 控制台 | ✅ | Gherkin 用例都断言了页面无 `pageerror`、无 console error（包括 CSP 违规） |

## 4. 缺陷清单

| 编号 | 标题 | 级别 | 故事 | 状态 |
|---|---|---|---|---|
| BUG-M3-01 | 保存后 180ms 关闭动画期间再次点击分类、“完成”或按回车，会重复记一笔 | **P1** | US-03 | 新建 |
| BUG-M3-02 | 从 JSON 恢复时不校验字段，非法金额被写入，本月合计算错 | **P1** | 数据安全（试用指南 §0） | 新建 |
| BUG-M3-03 | 恢复坏文件时提示为英文技术报错；含空行或缺 id 的文件整批失败，而不是跳过坏行 | P2 | 数据安全 | 新建 |
| BUG-M3-04 | 导出在 await（读 IndexedDB、生成文件）之后才调用 `navigator.share`，iOS 上可能 NotAllowedError；被吞掉后回退下载，仍提示“已下载” | **P1（待实机确认）** | 数据安全（试用指南 §0） | 新建，需实机 |
| BUG-M3-05 | 多个可点击元素热区小于 44×44pt | P2 | US-03/04、规范 §2.6 | 新建 |
| BUG-M3-06 | 流水行 aria-label 和可见文字顺序不一致（axe label-content-name-mismatch） | P3 | US-06 | 新建 |
| BUG-M3-07 | 记一笔面板打开时 toast 盖住分类区第二排下沿和渠道/备注行约 5 秒 | P3 | US-03（再记） | 新建 |

### BUG-M3-01 连点重复记账（P1）
- **环境**：Playwright WebKit，iPhone 13（390×664）；`3467817` 构建
- **步骤**：① 点“记” ② 输入 35 ③ 在 150ms 内点“餐饮”两次（或点“完成”两次；或在 Mac 上输入 35 后连按两次回车）
- **期望**：只保存 1 笔 ¥35.00
- **实际**：保存 2 笔，本月支出 ¥70.00。间隔 20、50、60、100、120、150ms 都能复现，0ms 和 250ms 不复现；回车连按 0～120ms 全部复现。Playwright 的触摸点击在 60ms 间隔时也复现过一次（面板在下滑，坐标会偏，所以不稳定）
- **原因（代码审查）**：`app/src/components/RecordSheet.tsx` 第 73～95 行（`3467817`，Prettier 后的行号）。`save` 在 `onSave` 返回后马上把 `saving.current` 设回 false（第 88 行），`close()`（第 68～71 行）要 180ms 后才卸载面板，这段时间 `expr` 没清空、`parsed.ok` 仍为 true，面板也还能点。物理键盘监听（第 108～116 行）没有“关闭中”判断
- **建议验收**：关闭中（`closing=true`）忽略所有保存入口；或保存成功后 `saving` 一直保持 true，直到卸载
- **证据**：`tests/qa/explore.spec.ts`（TC-03-3a/b/d，`test.fail`）；`iphone13-webkit-bug01-double-tap.png`

### BUG-M3-02 恢复不校验字段（P1）
- **环境**：WebKit iPhone 13；单测 fake-indexeddb
- **步骤**：我的 → 从 JSON 恢复 → 选 `app/tests/qa/fixtures/bad-fields.json`（合成：1 条正常 ¥10.00；1 条 `amount_cents: "35"`（字符串）；1 条 `amount_cents: 12.5`）
- **期望**：非法记录被拒绝或跳过并提示；本月支出 ¥10.00
- **实际**：提示“新增 3 条”；**本月支出显示 ¥100,035.12**（字符串参与 `+=`，变成了拼接），流水里出现 −0.35、−0.12。单测确认小数分、字符串金额、未知 type、超上限金额、字符串时间都会被写入
- **原因**：`app/src/backup.ts` 第 44～76 行，`restoreBackup` 只检查 `id` 和 `updated_at`（第 59 行）
- **触发条件**：只有导入非本 App 生成或手改过的文件才会触发，App 自己导出的文件不会。但试用期每天都要导出和恢复，一旦写进脏数据，只能手动删
- **证据**：`backup.qa.test.ts`（`it.fails`）、`tests/qa/backup.spec.ts` TC-BAK-3；`iphone13-webkit-bug02-bad-fields-totals.png`

### BUG-M3-03 坏文件提示不可读（P2）
- **步骤**：从 JSON 恢复，选 ① `not-json.json`（文本）② `bad-missing-id.json`（`transactions:[{amount_cents:100}]`）
- **期望**：中文可读的提示，例如“文件不是有效的 JSON”“第 N 条缺少 id，已跳过”；坏行跳过，其余照常恢复
- **实际**：① “从 JSON 恢复失败：JSON Parse error: Unrecognized token '这'” ② “从 JSON 恢复失败：Type error”（单测里是 `Iterator value undefined is not an entry object`；行为 `null` 时是 `Cannot read properties of null`），整批回滚。数据没有被写坏
- **位置**：`app/src/pages/MePage.tsx` 第 47 行（直接 `JSON.parse`）；`app/src/backup.ts` 第 56 行（`rows.map((r) => r.id)` 和 `bulkGet` 没有先过滤坏行，第 59 行的跳过逻辑执行不到）
- **证据**：`iphone13-webkit-bad-file-*.png`；TC-BAK-2

### BUG-M3-04 导出手势失效风险（P1，待实机确认）：详见第 6 节

### BUG-M3-05 热区小于 44×44（P2）
三个尺寸结果一致（iPhone 13 的数值）：

| 元素 | 实测 | 位置 |
|---|---|---|
| 记一笔面板“支出”“收入”切换 | 40×44 | `app.css` 第 421 行 `.seg button`（宽度不够） |
| 渠道 chip（内含透明 select） | 48×34 | 第 565 行 `.chip`（`min-height: 36px`）。**设计规范 §3 Chip“高 36”和 §2.6“≥44”本身矛盾**，请设计确认 |
| 备注输入框 | 284×37 | 第 583 行 `.note` |
| toast“撤销” | 56×40 | 第 355 行 `.toast button`（`min-height: 40px`） |
| 错误条“知道了” | 42×44 | 第 115 行 `.errbar button`（宽度不够） |

- **证据**：`a11y-iphone13-webkit.json` 等（`hot` 字段）；TC-A11Y-3

### BUG-M3-06 流水行读屏标签和可见文字不一致（P3）
- **实际**：可见文字是“合成牛肉面　餐饮 11:50 −35.00”，aria-label 是“支出 餐饮 35.00 元 合成牛肉面”。axe 判定 serious（WCAG 2.5.3，语音控制用户说可见文字点不中）
- **位置**：`app/src/components/TxRow.tsx` 第 24 行
- **影响**：Jason 不用读屏或语音控制，所以定 P3
- **证据**：`a11y-*.json` 的 `axe` 字段

### BUG-M3-07 面板打开时 toast 遮挡（P3）
- **步骤**：记一笔面板打开时出现 toast（例如“再记”保存后，或恢复完成后）
- **实际**：toast 固定在距底部 292px 处（`app.css` 第 362 行 `.toast.over-sheet`），z-index 80 高于面板。iPhone 13 和 SE 上会盖住分类第二排的文字和渠道/备注行，5 秒内点不到被盖住的部分
- **证据**：`iphone13-webkit-2-record.png`、`iphonese-webkit-3-record-more.png`

## 5. 探索式测试笔记（30 分钟）
- 连点、回车连按 → BUG-M3-01。
- 保存后 180ms 内点“记”没有反应：面板还在关闭，`setSheet(true)` 无效。影响很小，没有单独立缺陷，修 BUG-M3-01 时可以一起处理。
- 200 字备注、7 位整数金额、32 字符算式：布局正常。
- 删除后 5 秒内撤销正常。观察到一个问题：删 A 后马上删 B，A 的撤销 toast 被 B 的替换掉，A 就没法撤销了。US-10 属于迭代 1，记为待决问题。
- 开发配置里写着“Playwright 的 WebKit 不支持 setOffline + SW 组合”。实测 Playwright 1.65 WebKit 是**支持的**，建议把开发的离线用例也加到 WebKit 项目里（不是缺陷）。

## 6. 专项：导出在 WebKit 下的 NotAllowedError 风险（PM 追加）

### 6.1 代码审查结论：会在 await 之后才调用 share
调用链（行号以 `3467817` 的 `app/` 为准）：
1. `app/src/pages/MePage.tsx` 第 79 行：按钮 `onClick={exportJson}`（CSV 按钮在第 82 行），这里有用户手势。
2. 第 19～28 行 `run()`：同步执行 `setBusy(true)` 后 `await fn()`。
3. 第 30～38 行 `exportJson`：**`await buildBackup()`**（第 34 行）之后才调用 `saveFile(...)`。CSV 在第 39～43 行（第 41 行），也是 **`await buildCsv()`** 之后才调用。
4. `app/src/backup.ts` 第 19～31 行 `buildBackup`：第 20 行 `await Promise.all([3 个 IndexedDB toArray])`，第 29 行 **`await deviceId()`**（又读一次 IndexedDB）。`buildCsv` 在第 89～107 行（第 90 行），同样先 `await` 读两个表。
5. `app/src/backup.ts` 第 114～135 行 `saveFile`：第 120 行 `navigator.canShare?.(...)`，第 122 行 **`await navigator.share({ files })`**，这时距离点击已经隔了至少 2 轮 IndexedDB 回调。
6. 第 124～125 行 `catch`：只把 `AbortError` 当“取消”，**`NotAllowedError` 被静默吞掉**，接着走第 128～131 行 `<a download>.click()`（同样在 await 之后），第 134 行返回 `'downloaded'`，MePage 第 37 行提示“已下载 JSON”（CSV 在第 42 行）。
7. 没用剪贴板（`navigator.clipboard`），没有这条路径。

**风险**：iOS Safari 要求 `navigator.share()` 必须由用户手势触发。WebKit 对“手势在异步回调之后是否还有效”的处理和 Chromium 不同，社区里多次报过 iOS 上先 fetch 或读 IndexedDB 再 share 抛 NotAllowedError 的问题。一旦触发，用户会看到：① 系统分享面板不出现；② 代码回退到 `<a download>`，在主屏 standalone 模式下可能打开一个没有返回按钮的文件预览，也可能什么都不发生；③ 提示仍然是“已下载 JSON”，**等于假成功**。试用期“换链接前导出”是唯一的数据保险，所以按 P1 处理。

### 6.2 Playwright WebKit 复现尝试（`tests/qa/export-activation.spec.ts`，证据 `export-activation-webkit.json`）
| 用例 | 结果 |
|---|---|
| TC-EXP-0 环境 | Linux 上的 Playwright WebKit（UA Version/27.2）**没有 `navigator.share` / `navigator.canShare`**，有 `navigator.userActivation`。所以当前 App 在这里直接走下载分支，下载成功（TC-BAK-1） |
| TC-EXP-1 对照组 | 在 click 处理函数里同步调用注入的探针 share：`userActivation.isActive = true`，0ms |
| TC-EXP-2 导出 JSON，5 条 | 探针 share 在点击后 **4ms** 调用，`isActive = true`，提示“已导出 JSON” |
| TC-EXP-2 导出 JSON，5000 条 | 点击后 **62ms** 调用，`isActive = true` |
| TC-EXP-3 导出 CSV，5000 条 | 点击后 **94ms** 调用，`isActive = true` |

**结论：在 Playwright WebKit 里复现不了。** 按引擎的 `userActivation`（时间窗口模型），62～94ms 后手势仍然有效。但 iOS Safari 的 `share()` 门槛走的是系统 Safari 自己的实现，而且这里的 `share` 是注入的探针，不是真实的系统分享面板，所以**这个结果不能证明 iOS 上没问题，需实机确认。**

### 6.3 风险级别
**P1（待实机确认）。** 实机复现就维持 P1，并要求导出改法上线后再开始 3 天试用。实机 3 种情况都正常，就降为 P2：只剩第 124～125 行吞错误、导致“假成功”提示的问题。

### 6.4 请 Jason 在 iPhone 上确认的步骤（约 3 分钟）
前提：用 Safari 打开试用链接，并且已经“添加到主屏幕”。
1. **主屏模式，少量数据**：从主屏图标打开 → 记 2 笔（任意金额）→ 我的 → 点“导出 JSON（完整备份）”。看：**系统分享面板有没有弹出？** 弹出就选“存储到文件”，再到“文件”App 里确认 `jizhang-export-20261130.json` 存在且大小不为 0。
2. **主屏模式，CSV**：同一页点“导出 CSV（Excel 可打开）”，看点上和 1 一样。
3. **Safari 网页模式**：在 Safari 标签页（不是主屏图标）里重复第 1 步。
4. 每一步都记下：(a) 弹出分享面板 / 没反应 / 出现文件预览页 / 其他；(b) 底部 toast 显示的是“已导出 JSON”还是“已下载 JSON”；(c) 有没有出现顶部红色错误条，有的话截图。
5. **判定**：三步都弹出分享面板，并且 toast 是“已导出”→ 没问题；任何一步没反应、显示“已下载”或打开了预览页 → 复现，回报 PM。
（可选，如果手边有 Mac：用 Safari“开发 → iPhone → 该页面”打开 Web Inspector 控制台，复现时会看到 `NotAllowedError`，其他异常也会出现在控制台。）

### 6.5 “先生成后分享”改法的验收标准（给前端）
1. **手势内没有 await**：点击处理函数里第一个异步调用必须就是 `navigator.share(...)`（或者 `<a download>.click()`）。在它之前不能有 `await`、`.then`、`setTimeout`、读 IndexedDB 或 fetch。实现方式可以是“进入我的页 / 数据变化时预先生成备份 `File`，存进 state”，也可以是两步式（“准备备份”→“分享”两个按钮）。
2. **预生成内容是新的**：分享出去的内容必须包含点击前最后一次写入的数据。用例：记一笔后立刻（< 1 秒）导出，文件里有这一笔。
3. **错误分支诚实**：`AbortError` 提示“已取消”或不提示；`NotAllowedError` 和其他错误**不要静默回退后报“已下载”**，要给出可操作的中文提示，例如“系统没有允许分享，请再点一次导出”，并且保留红色错误条（规范 §3 错误条要求“写入失败必须可见”）。
4. **只有真的成功才提示成功**：share resolve 后才显示“已导出”；下载回退只在 `canShare` 不可用时使用。
5. **自动化**：`tests/qa/export-activation.spec.ts` 的探针在调用瞬间记录 `ms`（距点击）和 `userActivation.isActive`。验收要求 5000 条时 `ms ≤ 10` 且 `isActive=true`，并在探针里断言调用栈中没有 IndexedDB 回调（或者 `share` 在 click 事件的同一个任务里被调用）。同时补一条单测：`saveFile` 遇到 `NotAllowedError` 时返回错误，而不是 `'downloaded'`。
6. **实机回归**：按 6.4 的 3 个场景全部弹出分享面板，并且文件能存进“文件”App。
7. **体积**：预生成不能让“我的”页首次渲染卡顿。5000 条时进入“我的”页到可点击 ≤ 300ms（PRD 1 万条统计 ≤ 300ms 的同级别要求）。

### 6.6 补充（11:45，UTC+8）：前端“先生成后分享”改法 `874d51c` 的初验
写报告期间，前端已经提交 `874d51c feat(export): prepare files first, share synchronously on tap`。我对 HEAD 单独构建（4175 端口），用同一套探针复测（`export-activation-webkit-874d51c.json`）。对照 6.5 的验收标准：

| 标准 | 结果 |
|---|---|
| 1 手势内没有 await | ✅ share 在点击后 **1ms**（5 条 JSON）、**8ms**（5000 条 JSON）、**1ms**（5000 条 CSV）调用，`isActive=true`（旧版是 4/62/94ms）。代码：`app/src/backup.ts` 第 170～185 行 `deliverFile` 同步调用 `navigator.share` |
| 2 预生成内容是新的 | ⚠️ 本轮没做专门用例（“记一笔后 < 1 秒导出”）。TC-BAK-1 往返对账仍然通过 |
| 3 错误分支诚实 | ❌ `backup.ts` 第 176～180 行：非 `AbortError`（包括 `NotAllowedError`）仍然返回 `'downloaded'`，并在 share 被拒之后（已经不在手势内）才回退下载 |
| 4 只有真成功才提示成功 | ❌ `MePage.tsx` 第 48 行：上述情况仍然提示“已下载 JSON/CSV” |
| 5 自动化 | ✅ 前端自带 3 条导出 E2E；QA 探针 4/4 通过 |
| 6 实机回归 | ⏳ 仍需按 6.4 节在 iPhone 上确认 |
| 7 体积 | ✅ 入口 JS gzip 110.1 KB（vite 报告值），在 200 KB 预算内 |

**结论**：手势失效的主要风险已经由 `874d51c` 消除（引擎层面）。BUG-M3-04 降为“**P2：NotAllowedError 时假成功提示**”，加上实机确认。M3 试用如果用 `874d51c` 之后的构建，放行条件 ① 可以改为“实机按 6.4 节确认一次即可”。这次初验只跑了 iPhone 13 WebKit 上的导出、备份、Gherkin 用例（18/18 符合预期），**没有对 `874d51c` 做全量回归**。

## 7. 风险与待决问题
1. **实机项未覆盖**：主屏全屏启动和图标（US-01 的 Then）、安全区（刘海、灵动岛、Home 条）、系统字号放大、iOS 存储清理策略、冷启动 ≤1.5 s、BUG-M3-04。都在试用指南 §4 的观察项里，或在本报告 6.4 节。
2. **WebKit ≠ iOS Safari**：Playwright WebKit 是 Linux 构建，没有 `navigator.share`，也不支持 `env(safe-area-inset-*)` 的真实数值。凡是涉及这些的结论都以实机为准。
3. **共享 box 的并发改动**：测试期间有人改了 `app/src`、重建了 `app/dist`，4173 端口的预览服务也是别人的（我没有停它）。终轮已经改为从提交单独构建，并在 4174 端口复测。以后建议 QA 构建和预览都放在独立目录或端口，或者 CI 里做。
4. **设计规范自相矛盾**：Chip 高 36 和热区 ≥44 冲突（BUG-M3-05），请设计 bot 定一个。
5. **连续删除时撤销被覆盖**（第 5 节）：US-10 在迭代 1 验收时要覆盖。
6. **严重级别请 PM 复核**：BUG-M3-02 的影响是“算错”（按规范可以算 P0），但触发需要非 App 生成的文件，所以我定为 P1。如果 PM 认为试用期会手改备份，请升为 P0。
7. **QA 文件被并入别人的提交**：QA 文件 git add 后、提交前，其他 bot 用共享索引提交了 `c5658ed feat(db): Dexie v2 ...`，把 QA 测试、06/07 报告和证据一起带进去了，内容完整但提交信息不对。为了不改写共享 main 的历史，我没有 amend 或 rebase；PM 如果需要，可以在合并说明里注明。
8. **新增 devDependency**：`@axe-core/playwright` 4.14.1，用于 WCAG 自动扫描，只在测试时使用，不进生产包，首包体积不变（105.7 KB）。

## 8. 新增测试文件
| 文件 | 内容 |
|---|---|
| `app/playwright.qa.config.ts` | QA 专用配置：WebKit iPhone 13 / 15 Pro Max / SE + Chromium SW；`QA_BASE_URL` 可以指向单独构建；不改开发原有的 `playwright.config.ts` |
| `app/tests/qa/helpers.ts` | 固定时间、导入夹具、截图（`QA_EVID` 可改证据目录） |
| `app/tests/qa/us-gherkin.spec.ts` | US-01～07 Gherkin 逐条验收，加删除撤销 |
| `app/tests/qa/explore.spec.ts` | 连点、回车（BUG-M3-01）、长备注、超长算式 |
| `app/tests/qa/offline-webkit.spec.ts` / `offline-chromium.spec.ts` | 离线（WebKit + Chromium，包括浏览器重启） |
| `app/tests/qa/persistence.spec.ts` | WebKit 浏览器重启后数据仍在 |
| `app/tests/qa/backup.spec.ts` | UI 导出导入往返、重复导入、坏文件 |
| `app/tests/qa/a11y.spec.ts` | axe、对比度、热区 |
| `app/tests/qa/screens.spec.ts` | 三个尺寸截图和布局检查 |
| `app/tests/qa/export-activation.spec.ts` | 导出手势探针（BUG-M3-04） |
| `app/tests/qa/fixtures/*`（含 `make.mjs`） | 合成夹具，可重新生成 |
| `app/src/core/__tests__/money.qa.test.ts` | 金额边界与整数分 |
| `app/src/__tests__/backup.qa.test.ts` | 往返对账与坏文件 |

缺陷用例用 `it.fails` / `test.fail` 标记：缺陷修复后这些用例会“意外通过”，提醒把标记去掉。

**复现命令**（在 `app/` 下）：`npx vitest run`；`npx playwright test -c playwright.qa.config.ts`（终轮另设 `QA_BASE_URL=http://127.0.0.1:4174 QA_EVID=<证据目录>`）。
