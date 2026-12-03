# 遗留 QA 意外失败分类（WIP 草稿，未完成）

> 测试运维 ｜ 2026-12-03 13:55（UTC+8）｜ 被测：main e12a8f8（worktree /workspace/jizhang-qa，分支 qa/layout-geometry）
> 运行：`QA_PORT=4350 pnpm exec playwright test -c playwright.qa.config.ts` → 110 通过（含预期失败）/ 6 跳过 / **22 意外失败**
> （上次在 5c8f427 上是 21 个；多出的 1 个是 empty-state「空状态布局：明细」@iphone13，待复跑确认是否偶发）
> 状态：初步结论，尚未逐条反向验证，也未对照 PRD / 用户故事逐段引用。暂停原因：PM 调整优先级。

## 初步结论

| 用例（文件:行） | 设备 | 现象 | 初步分类 | 依据 / 待补 | 建议动作 |
|---|---|---|---|---|---|
| explore.spec.ts:19 TC-03-3a（60ms、120ms 两条） | 13、14 | `open(page, false)` 不固定时钟，今天是 12 月，首页标题等 /十一月/ 等不到 | ② 用例过时（依赖日期） | helpers.ts `open()` 只在 fixed=true 时 setFixedTime；断言写死「十一月」 | QA 更新用例：固定时钟或标题匹配当月；待验证固定时钟后产品行为是否通过 |
| explore.spec.ts:30 TC-03-3b | 13、14 | 同上 | ② | 同上 | 同上 |
| explore.spec.ts:39 TC-03-3d | 13、14 | 同上 | ② | 同上 | 同上 |
| explore.spec.ts:50 TC-03-3c | 13、14 | 同上 | ② | 同上 | 同上 |
| explore.spec.ts:62 TC-UI 长备注 | 13、14 | 同上 | ② | 同上 | 同上 |
| explore.spec.ts:75 TC-UI 超长算式 | 13、14 | 同上 | ② | 同上 | 同上 |
| us-gherkin.spec.ts:145 删除 + 5 秒撤销 | 13、15PM、SE | 同上（`open(page, false)`） | ② | 同上 | 同上 |
| backup.spec.ts:79 TC-BAK-2 坏文件 | 13、14 | 其他 App 的 JSON 期望「不是记账 App 导出的 JSON 文件」，实际「从 JSON 恢复失败：出了点问题，请再试一次」 | ① 真 bug（倾向） | backup.ts:134 仍抛出具体中文原因，但界面统一走 user-errors 映射，落到兜底「出了点问题」；design-system §3A.5 要求 JSON 解析失败→「文件不是有效的备份」，具体原因不应丢失 | 前端修（导入错误保留具体原因）；QA 同时按 §3A.5 新文案核对断言（「文件不是有效的 JSON」可能也需改成「文件不是有效的备份」） |
| review-a749e5c.spec.ts:60 规则 20（5 MiB+1 字节） | 13、14 | 期望「文件超过 5 MB」，实际「从 JSON 恢复失败：出了点问题，请再试一次」 | ① 真 bug（倾向） | backup.ts:211 抛「文件超过 5 MB，不像是本 App 的备份」，同样被映射成兜底文案；规则 20 来自 review §4 / SEC-05 | 前端修 |
| empty-state.spec.ts:17 空状态布局：明细（新增） | 13 | 上留白 28.5 应小于下留白 17.75 | 待定 | 5c8f427 上未失败；需复跑判断偶发，或是否随 e12a8f8 之后的改动/redesign 空状态（箭头、插画）合法变化 | 待复跑 |

## 剩余要做
- 用固定时钟临时副本复跑 explore / us-gherkin 9 条，确认产品行为本身通过（否则改判 ①）。
- 读 MePage.tsx / App.tsx 导入错误路径，确认 TC-BAK-2 和规则 20 是 user-errors 映射吞掉了具体原因，并补 git 提交出处。
- 逐条引用 docs/02-prd.md、03-user-stories.md、09-iter1-frontend-plan.md、10-handoff.md §5.1，核对是否有 ③（v1.0 范围外）。
- 复跑 empty-state 明细 @iphone13。
