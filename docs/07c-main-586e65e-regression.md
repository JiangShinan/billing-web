# 07c main 586e65e 回归：清理预期失败、BUG-M3-02/04、SEC-02/03、F1/F4

- 日期：2026-11-30（UTC+8）。被测代码：main `586e65e`（含 a749e5c、54bf70e、07b93c7、71d8096、0cab9f8、e9ce9f4、66a67ea）。在 worktree `/workspace/jizhang-qa` 构建，`app/scripts/serve.mjs` 在 127.0.0.1:4300 提供服务。合成数据
- 单元测试：vitest + fake-indexeddb；E2E：Playwright WebKit（iPhone 13 / 14 / SE / 15 Pro Max）+ Chromium（SW）

## 1. 去掉已修好的预期失败（逐条确认是修好了，不是断言太松）

| 用例 | 处理 | 怎么确认 |
|---|---|---|
| backup.qa.test.ts「缺 id / updated_at 的行被跳过」 | it.fails → it | 断言本来就严：skipped=2、库里 0 条 |
| backup.qa.test.ts「行为 null 时…」 | it.fails → it，**收紧**：返回结果时要求 skipped=1，抛错时要求中文；库里 0 条 | 原断言只看“不是英文报错”，太松 |
| backup.qa.test.ts「字段非法…不应被导入」 | it.fails → it，**收紧**：加上“5 条坏行一条都不写入” | |
| sec02-restore.qa.test.ts 10 条 | it.fails → it；「5MB 备注」**收紧**为必须不写入（原来允许截断到 200） | 这 10 条在 71d8096 上逐条确认过失败原因（见 07 / SEC 提交） |
| backup.spec.ts TC-BAK-3 | test.fail 去掉；改为直接走「我的 → 从 JSON 恢复」，断言 toast「导入 1 条…跳过 2 条」、本月支出 ¥10.00、只有 1 行 | |
| sec02-restore-ui.spec.ts 两条 | 去掉 test.fail；toast 正则允许中间的「（新增…更新…）」 | |
| sec01 三个用例 | 已在 ba53736 改为正常用例 | |
| explore.spec.ts TC-03-3a/3b/3d | 已在 ba53736 去掉 | |
| 仍保留预期失败 | sec03 的 SEC-04 字符集扩展 24 条（全角、前导空白、NBSP、零宽、BOM；负责人前端，待排期）；a11y BUG-M3-05/06；点击区复测（07a 遗留 P2，负责人前端） | |

## 2. TC-BAK-2 改写

非 JSON、其他 App：仍弹中文错误条（「从 JSON 恢复失败：文件不是有效的 JSON」「…不是记账 App 导出的 JSON 文件」），不写入。缺 id：**不再弹 alert**，toast「已恢复：导入 0 条（新增 0 条，更新 0 条），跳过 1 条」，记录数 0。通过。

## 3. 回归结果

| 项 | 用例 | 结果 |
|---|---|---|
| 坏行跳过 + 「导入 N 条，跳过 M 条」 | sec02-restore.qa（10）、sec02-restore-ui 混合文件、TC-BAK-2/3 | 通过 |
| 剥离 `__proto__` / `constructor` / 未知字段 | regress-iter1「__proto__…」 | 通过 |
| 超前时间戳 | 9e15 跳过；比现在快 6 分钟跳过、快 4 分钟接受（上限 5 分钟） | 通过 |
| 系统分类不能被备份改名、改类型、取消系统标记、隐藏、删除 | regress-iter1（2 条）+ sec02 1 条 | 通过 |
| 备份不能新增系统分类 | regress-iter1 | 通过 |
| 5 MiB 在读文件前拒绝 | 单元：正好 5,242,880 会读内容，5,242,881 不调用 `text()` 直接拒绝；E2E：5.5 MB 拒绝 | 通过（正好 5,242,880 的 E2E 选文件放到反例段） |
| 首包没有 zod | bundle.spec：入口块和它的 modulepreload / 静态依赖里没有 `$ZodType`，zod 只在懒加载块 | 通过 |
| SEC-03 渠道 / id 列 = + - @ 制表符 回车 开头加前缀 | sec03-csv（新增「回车开头」） | 通过 |
| BUG-M3-04 | bug-m3-04.spec（mock navigator.share）：NotAllowedError → 改为下载、提示「分享未完成，已改为下载 JSON…」、出现「重试分享 JSON」，重试成功后「已导出 JSON」、重试按钮消失；分享成功不下载；AbortError 不提示、不下载、无重试；两次调用时 userActivation 都在 | 通过（3 条） |
| F1 老设备改名，新设备初始化后不被覆盖 | regress-iter1：A 改「吃饭」→ 备份 → 全新 B 恢复是「吃饭」；B 重开仍是「吃饭」；B 初始化时的种子备份恢复回 A 也不改回去；分类 id 不重复 | 通过 |
| F4 撤销导入后再导入 | regress-iter1 2 条：整批撤销后再导入 → 复活 3 条、同 id、不新增、用户改过的备注保留、登记 outbox，第三次导入算重复；部分撤销 → 1 复活 1 重复 | 通过 |

## 4. 数量

- vitest（QA 的 5 个文件）：138 条，114 通过，24 预期失败（全是 SEC-04），0 失败。全量 vitest：397 条，373 通过，24 预期失败。
- Playwright 全量 QA（iphone13 / 14 / SE / 15PM / chromium-sw）：126 条，113 通过，7 预期失败（a11y ×3、点击区 ×4），6 跳过（只在指定机型跑的），0 失败。

## 5. 新问题

无 P0 / P1。本段没有新发现；遗留的 P2/P3 见 07a、07b。
