# 遗留 QA 意外失败分类

> 测试运维 ｜ 2026-12-03（UTC+8）｜ 被测：main `e12a8f8`（之后 main 只快进了文档 / ops 提交，不影响这些用例）
> 运行：`QA_PORT=4350 pnpm exec playwright test -c playwright.qa.config.ts` → 110 通过（含预期失败）/ 6 跳过 / **22 个意外失败**
> 22 = explore 14 + us-gherkin 3 + TC-BAK-2 2 + 规则 20 2 + empty-state 1。本文**没有改动任何用例的断言**，只给分类和建议。
> 复核方式：日期类用例用「固定时钟」临时副本复跑，全部通过（临时副本已删除）；导入报错 4 条读源码确认调用路径；empty-state 反复跑 3 次并按动画时序推算。

> **处理进度**：② 的 18 条已改（explore / us-gherkin 改用固定时钟，empty-state 等入场动画结束再量），① 的 4 条按 PM 指示保持失败，等 restore-errors 合入后再按新文案改。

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

## 后续追加：并行 / 高负载下的偶发失败（不在上面的 22 条里）

### D. 行操作面板截图偶发（②，用例等待不足）
- **用例**：`tests/iphone/pages.spec.ts` 「行操作面板」（基线 `row-actions.png`）。sw-update 分支的回归里失败过一次：对比图（`/workspace/jizhang-qa-shots/row-actions-flake/expected-actual-diff-from-sw-update-run.png`）里实际截图比基线多往上滚了约 100px，下面整页都错位。与端口无关。
- **原因**：`seed()` 之后页面刚 reload，各行还在 `.rise` 入场动画里（`rise-in` 420ms，`translateY(10px)` + 渐显）。此时 `tx-row` 点击要等元素稳定、滚到可点位置，滚动区（`main.scroll`）被带着往上滚了一截，行操作面板弹出后底下的列表已经偏了，截图和基线对不上。机器越忙，点击越容易落在动画里，所以偶发。
- **修法（只改测试）**：点击前等所有「有限时长」的动画播完——注意 `.rise` 是 `animation-fill-mode: both`，播完仍留在 `document.getAnimations()` 里（`playState = finished`），所以数的是「还没 finished 的」而不是数组长度；再断言 `main.scroll` 的 `scrollTop === 0` 才点；截图前再断言一次 `scrollTop === 0`。
- **验证**：`--workers=4 --repeat-each=12`，12 / 12 通过。修复前的失败是开发从 trace 里看到的，这里没有用旧版本在高负载下复现。
- **产品**：无问题。

### E. sw-update「单帧最大位移 < 30px」偶发（②，阈值与帧间隔无关）
- **用例**：`tests/e2e/sw-update.spec.ts`「点「稍后」内容平滑回位」。高负载下失败的那帧：两帧间隔 91ms，h1 移了 32.9px。
- **原因**：提示条收起是 `--upd-dur` 320ms 的过渡（`cubic-bezier(0.45, 0, 0.25, 1)`），内容共位移 72px。过渡本身是平滑的，但固定的「每帧 < 30px」只在帧间隔约 16ms 时成立；帧间隔拉到 91ms，平滑过渡在最快的一段一帧就能走 30px 以上（这条缓动在 91ms 窗口里最多走总位移的约 73%，即约 53px）。不是页面在跳。
- **修法（只改测试）**：新增 `tests/e2e/helpers/frame-steps.ts`，按帧间隔折算上限：单帧位移 ≤ 总位移 × 缓动曲线在「一个帧间隔长的窗口」里最多走的进度 × 1.1 + 1px。帧时间改用 rAF 的时间戳。「中间过渡帧 ≥ 4」也随帧率折算（卡到 91ms 时一共只有约 3 帧），但至少 1 帧；一帧跳完 = 0 帧，仍然失败。
- **反向验证**：① `tests/e2e/frame-steps.spec.ts`（纯计算，7 条）：16ms / 91ms / 全程 91ms 的平滑过渡都通过，其中一组数据单帧位移 > 30px（旧阈值会失败）；16ms 帧里一帧跳 72px、91ms 帧里一帧跳 72px（上限约 58px）、16ms 间隔分两帧各 36px，都被抓到。② 真实页面上临时注入 `*{transition:none !important}` 再点「稍后」：WebKit 和 Chromium 都失败（`第 3 帧位移 -72.0px / 间隔 17ms，上限 11.7px`）；用例已还原，没有提交这段注入。
- **验证**：`sw-update-webkit` + `sw-update-chromium`（`-g 提示条占位置`）5 / 5 通过。
- **产品**：无问题。

### F. 导出页 SE 上 toast 盖住「重试分享」（①，已修：fix/export-toast-clear）
- **用例**：`tests/layout/pages.spec.ts`「分享被拒·重试按钮」，仅 `iphonese-webkit`（375×667）。14 / 15PM 通过。已标 `test.fail`。
- **现象**：分享被拒后 toast「分享未完成」盖住 `export-retry`「重试分享 JSON」88%（盒子 306×44，被盖区域 y 435.5–474），按钮不可点。确定可复现。
- **原因**：`.xpg-body` 的 padding 未计入 `--toast-clear`。导出页是 dialog，布局检查把其中的按钮当非滚动层，toast 遮挡算失败。
- **修复**：`fix/export-toast-clear`：`.xpg-body` 的 `padding-bottom` 改为 `max(var(--s-4), var(--toast-clear, 0px))`，被盖住时只滚到按钮露出。
- **结果**：已去掉 `test.fail`。反向验证：修复前（main f2f47aa）去掉标记后 SE 失败（toast 盖住 88%），14 / 15PM 通过；修复后三机型通过。JSON / CSV、带 / 不带更新提示条，SE 上「重试分享」306×44，44×44 采样 484/484 命中，按钮底缘在 toast 上方 11.5px，点一下分享成功。

## 不属于上述 22 条、但相关的说明

- 本文之外还有 `test.fail` 标记的预期失败用例（见 `docs/07e`），不在「意外失败」里。本节 F 这条已在上面登记。
- 没有任何一条被判为 ③：v1.1 的微信 / 支付宝导入、云同步、门禁、R2 备份都不在这批失败里（对应用例本来就不在 qa 套件里启用）。

### G. 下钻页 / 明细行副标题窄屏折行（**已修，fix/drilldown-subtitle 574f6e1**）

行副标题 = 分类名 + 渠道 + 时间。6 字分类名 + 渠道 + 大金额时会折成两行，且常在词中间断开（如「支|付宝」「微|信」）；SE 上 ¥9,999,999.99 + 「共享单车月卡　支付宝」即出现。PM 口径：副标题多行算失败。

- 检查：layout-geometry 新增规则 6（kind `subtitle`）+ `tests/layout/subtitle.spec.ts` 压力矩阵（5 种名长 × 6 渠道 × 5 档金额 = 150 行，明细首页 + 5 个下钻页，三机型 × 有无提示条，36 个用例）。
- 修复：TxRow 副标题拆成 `.s-n`（分类名，单行 + 省略号）/ `.s-r`（渠道 + 时间，不折行）。
- 反向验证：8681bdf（无修复）36 个用例里 30 个失败（全部是「副标题折成 2 行」，含 SE「共享单车月卡　支付宝」）；修复后 36/36 通过，连跑两次。
- 遗留观察：SE 上金额 ¥9,999,999.99 + 渠道时，分类名可能被挤到只剩「…」（约 7px），规则 6 对此只报 warn（要求是省略而不是折行）。
