# 遗留 QA 意外失败分类

> 测试运维 ｜ 2026-12-03（UTC+8）｜ 被测：main `e12a8f8`（之后 main 只快进了文档 / ops 提交，不影响这些用例）
> 运行：`QA_PORT=4350 pnpm exec playwright test -c playwright.qa.config.ts` → 110 通过（含预期失败）/ 6 跳过 / **22 个意外失败**
> 22 = explore 14 + us-gherkin 3 + TC-BAK-2 2 + 规则 20 2 + empty-state 1。本文**没有改动任何用例的断言**，只给分类和建议。
> 复核方式：日期类用例用「固定时钟」临时副本复跑，全部通过（临时副本已删除）；导入报错 4 条读源码确认调用路径；empty-state 反复跑 3 次并按动画时序推算。

## 汇总

| 类别 | 条数 | 用例 | 一句话 |
|---|---|---|---|
| ① 真 bug | **4** | TC-BAK-2 ×2、规则 20 ×2（13、14 各一） | 恢复 JSON 时具体中文原因被 `user-errors` 映射吞掉，用户只看到「出了点问题」 |
| ② 用例过时 / 用例自身问题 | **18** | explore ×14、us-gherkin ×3、empty-state ×1 | 17 条是 `open(page, false)` 没固定时钟 + 断言写死「十一月」，今天是 12 月；1 条是只等 300ms，入场动画还没结束 |
| ③ v1.0 范围外 | **0** | — | 逐条核对 `docs/v1.0-scope.md`、PRD、用户故事、handoff §5.1，没有一条属于 v1.1 以后的功能 |
| 待定 | 0 | — | — |

范围核对：导入 / 恢复（US-49，FR-7.3）在 v1.0 范围内——`docs/v1.0-scope.md` 第 32 行「从 JSON 恢复：只保留合并式」；
记一笔 / 删除撤销（US-03、US-10）、明细空状态（US-06 与设计 §3A.4 / §14.5）都是 v1.0 已实现的功能，不是 ComingSoon 页面。

## 明细

### A. 日期类（②，17 条）：`open(page, false)` 不固定时钟

| # | 用例（文件:行） | 设备 | 现象（一句话） | 类别 |
|---|---|---|---|---|
| 1–2 | explore.spec.ts:19 TC-03-3a（60ms、120ms 各一条） | 13、14（共 4 条） | 打开首页后等不到标题 /十一月/ | ② |
| 3 | explore.spec.ts:30 TC-03-3b | 13、14（2） | 同上 | ② |
| 4 | explore.spec.ts:39 TC-03-3d | 13、14（2） | 同上 | ② |
| 5 | explore.spec.ts:50 TC-03-3c | 13、14（2） | 同上 | ② |
| 6 | explore.spec.ts:62 TC-UI 长备注 | 13、14（2） | 同上 | ② |
| 7 | explore.spec.ts:75 TC-UI 超长算式 | 13、14（2） | 同上 | ② |
| 8 | us-gherkin.spec.ts:145 删除 + 5 秒撤销 | 13、15PM、SE（3） | 同上 | ② |

（explore 7 个用例 × 13/14 = 14 条；加 us-gherkin 3 条，共 17 条。）

- **证据**：`app/tests/qa/helpers.ts` 的 `open(page, fixed = true)` 只在 `fixed=true` 时 `page.clock.setFixedTime(NOW)`；这两个文件都用 `open(page, false)`，
  走真实系统时间，而首页标题是当月（今天 2026-12-03 → 「十二月」），断言写死 `/十一月/`。11 月内跑这些用例是绿的，12 月 1 日起必红。
- **复核**：把这两个文件复制成临时副本，把 `open(page, false)` 换成固定时钟（NOW = 2026-11-30），在 13 / 14 / 15PM / SE 上复跑，这批用例（explore 7 个、gherkin 1 个，覆盖所有失败过的机型）**全部通过**，产品行为没问题。
- **建议动作**：QA 更新用例（改用 `open(page)` 固定时钟，或把标题断言改成「当月」）。无需前端动作。
- 这类用例对日期敏感，每个月初都会再红一次，建议同时在 `docs/07e` 里记一笔。

### B. 恢复 JSON 的报错文案（①，4 条）

| # | 用例（文件:行） | 设备 | 现象 | 类别 |
|---|---|---|---|---|
| 9 | backup.spec.ts:79 TC-BAK-2 坏文件（其他 App 的 JSON；非 JSON） | 13、14（2） | 期望「不是记账 App 导出的 JSON 文件」「文件不是有效的 JSON」，实际只显示「从 JSON 恢复失败：出了点问题，请再试一次」 | ① |
| 10 | review-a749e5c.spec.ts:60 规则 20（5 MiB + 1 字节） | 13、14（2） | 期望「文件超过 5 MB」，实际同上 | ① |

- **代码路径**：`MePage.tsx:73` `run('从 JSON 恢复', …)` → 失败走 `App.tsx` 的 `fail(e, '从 JSON 恢复')` → `core/user-errors.ts` 的 `userFacingError` / `mapUserErrorReason`。
  `backup.ts:134 / 211 / 216` 抛的是具体、可读的中文原因（「不是记账 App 导出的 JSON 文件」「文件超过 5 MB，不像是本 App 的备份」「文件不是有效的 JSON」），
  但 `mapUserErrorReason` 只认存储类错误（配额 / 数据库关闭等）和英文解析错误，认不出这些中文消息，统一落到兜底「出了点问题，请再试一次」。
- **出处**：映射由提交 `58e01c2`（user-errors）引入。`docs/07c-main-586e65e-regression.md:22` 和 `docs/07d-review-a749e5c-counterexamples.md:28` 记录过这两条在 58e01c2 之前是通过的；
  `docs/07-m3-test-report.md:121` 的 TC-BAK-2 预期就是读得懂的原因。所以是 58e01c2 带来的回归。
- **设计依据**：`design/design-system.md` §3A.5（第 263–264 行）规定「〈动作〉失败：〈人能看懂的原因〉，〈下一步〉」，且 JSON 解析失败应写「文件不是有效的备份」，只有未知错误才用「出了点问题」。
  现在用户能得到的信息比设计规定的少，不符合设计。
- **范围**：US-49（从 JSON 恢复，P1）、FR-7.3；`docs/v1.0-scope.md` 第 32 行明确保留合并式恢复 → v1.0 范围内。
- **建议动作**：**前端修**——`user-errors` 里保留 backup.ts 的具体中文原因（或映射到 §3A.5 的文案）。
  修完后 **QA 还要对齐断言文案**：设计写「文件不是有效的备份」，而 TC-BAK-2 断言的是「文件不是有效的 JSON」，需要 PM / 设计确认最终文案后再改其一。
  这四条现在保持失败，不 skip，用来盯住这个回归。

### C. 空状态布局（②，1 条）

| # | 用例（文件:行） | 设备 | 现象 | 类别 |
|---|---|---|---|---|
| 11 | empty-state.spec.ts:17 空状态布局：明细 | 13（390×664，偶发） | 「上留白 28.5 应小于下留白 17.75」；14 / SE 不失败；连跑 3 次失败 2 次 | ② |

- **证据**：用例固定等 `waitForTimeout(300)` 后就量 `.empty` 的 `getBoundingClientRect()`。`.empty` 带 `.rise` 入场动画（`app.css:299` `rise-in`，`--d-slow` 420ms，`translateY(10px)` 起，加 `--i × 60ms` 延迟），300ms 时还在位移中，
  量到的 top 偏大、bottom 偏小。把位移约 10px 加回去：上 18.5、下 27.75，比例 = 2:3，正好是 `app.css` 里 `.empty-space-top` flex 2 / `.empty-space-bot` flex 3 的设计值（设计 §3A.4 / §14.5）。
  矮屏 664 下留白总量只有约 46px，所以 10px 的动画位移就够翻转大小关系；14（844）留白大，不受影响。这也解释了为什么它偶发。
- **未做的验证**：没有再用「等动画结束」的副本复跑。结论来自源码 + 数值推算；如要 100% 确认，把 `waitForTimeout(300)` 换成「等 `document.getAnimations()` 里有限动画结束」跑几次即可。
- **建议动作**：QA 更新用例（等入场动画结束再量，或 `emulateMedia({ reducedMotion: 'reduce' })`）。产品无问题。

## 不属于上述 22 条、但相关的说明

- 本文之外还有 `test.fail` 标记的预期失败用例（见 `docs/07e`），不在「意外失败」里。
- 没有任何一条被判为 ③：v1.1 的微信 / 支付宝导入、云同步、门禁、R2 备份都不在这批失败里（对应用例本来就不在 qa 套件里启用）。
