# 07a 设计 P1 修复回归（D-01 / D-02 / D-03 + 点击区复测）

- 测试日期：2026-11-30（UTC+8）
- 被测版本（after）：Mac 试用包 `jizhang-mac-trial-20261130115652-a58833c.tar.gz`（sha256 ab01c00f…49888 已核对一致），解压到 `/tmp/qa-pkg`，用包里的 `serve.mjs` 在 127.0.0.1:4300 提供 `dist/`。包对应提交 a58833c，包含 b726649 D-01、56f23de D-02、3b067ff D-03，以及 ff65d89、07b93c7、a749e5c、3168ea1、58b7684。测试代码用 worktree `/workspace/jizhang-qa` 里的
- 对照版本（before）：`f9f0545`（b726649 的父提交，三个修复都不在），`git archive` 到 `/tmp/qa-before` 构建，端口 4301
- 设备：Playwright 1.65 WebKit 模拟 iPhone SE（375×667）、iPhone 14（主屏全屏 390×844）、iPhone 15 Pro Max（430×932）。另外在 main 上用 iPhone 13 的 Safari 视口（390×664）补跑过一次，D-01～D-03 结论和 SE 一致。语言 zh-CN，页面时钟固定 2026-11-30 12:30（UTC+8）
- 用例：`app/tests/qa/p1-regression.spec.ts`；点击区量法：`app/tests/qa/hit.ts`（共享 helper）
- 截图和数据：`design/qa-regression-p1/{before,after}-<设备>-{d01-digits,d02-save-error,d03-sheet,obs-toast-over-actions}.png` 和 `*-metrics.json`。前端提供的参考图在 `/workspace/jizhang-shots/p1-fixes/`
- 数据：全部是合成数据，写入失败也是模拟的

复跑命令（worktree 的 `app/` 目录下）：

```
QA_LABEL=after QA_BASE_URL=http://127.0.0.1:4300 npx playwright test -c playwright.qa.config.ts p1-regression \
  --project iphonese-webkit --project iphone14-webkit --project iphone15pm-webkit
```

## 结论

| 项 | before f9f0545 | after 包 a58833c | 结论 |
|---|---|---|---|
| D-01 数字等宽 | 3 台都失败：111.11 = 106.61px，888.88 = 132.20px（40px 粗体）；单个数字最窄 93.2，最宽 119.2（5 位） | 3 台都是 111.11 = 888.88 = 132.61px（40px），0–9 五位宽度都是 119.2；换算成 16px 是 53.04px，和前端报的 53.05px 一致。字体 19,904 B（19.4 KB ≤ 20 KB；58b7684 补了 28 个标题字，从 16,624 B 涨上来，离上限只剩 576 B，再补字要注意），`document.fonts.check` 已加载 | **通过** |
| D-02 保存失败时“取消”可点 | 3 台都失败：错误条（top 0–82 / 0–65）盖在“取消”（top 4–48）上，elementFromPoint 三个采样点都不是“取消” | 3 台：内联错误在 52–129，不和“取消”（4–48，64×44）重叠；中心、左上、右下三个点 elementFromPoint 都命中“取消”；点“取消”后面板关闭；恢复写入后能正常记账 | **通过**（另有观察 O-1、O-2） |
| D-03 分类区贴近键盘 | 备注行底到键盘顶：SE 22px，14 199.2px，15PM 287.2px；留白都在下面 | 3 台都是 12px；弹性留白移到算式提示和分类之间（SE 10、14 187.2、15PM 275.2px） | **通过** |
| 点击区 ≥ 44×44（实际点击区） | 见下 | 见下，仍有 4 处 < 44 | **不通过**（遗留，非本次三个提交的范围） |

D-02 的写入失败模拟：用 `page.evaluate` 改写 `IDBObjectStore.prototype.put` 和 `add`，打开开关后抛 `QuotaExceededError`。Dexie 的 put、add、bulkPut 最后都走这两个方法，所以 56f23de 改用 put 之后照样能拦住。

## 点击区复测（after 包 a58833c）

量法：从元素中心沿水平和竖直方向，每 0.5px 用 `document.elementFromPoint` 探测，连续命中本元素或它的子孙的范围就是实际可点的宽和高。`::before` / `::after` 扩出来的区域会命中宿主元素，所以会算进去。被别的层盖住的部分不算。整体被弹层盖住（中心点就不命中）的元素当前不可点，单列，不判失败。

| 状态 | 元素 | 视觉 | 实际点击区 | 设备 |
|---|---|---|---|---|
| 记一笔 | 顶栏“支出”/“收入”切换 | 40×44.1 | 40×45（宽不够） | 3 台 |
| 记一笔 | 支付渠道 chip（.chip） | 50×36 | 50×36 | 3 台 |
| 记一笔 | 备注输入框（.note） | 宽×37 | 宽×37 | 3 台 |
| 记一笔·保存后 toast | toast“撤销” | 56×40 | 56×40 | 3 台 |
| 记一笔·保存后 toast | 支付渠道 / 备注 被 toast 盖住一部分 | 50×36 / 宽×37 | 50×29.5 / 宽×30 | 3 台 |
| 明细 / 操作单（toast 消失后）/ 我的 | — | — | 全部 ≥ 44 | 3 台 |

说明：

- 简报里说“chip 视觉 36、用 ::before 扩到 44 的算通过”。但 a58833c 的 `app/src/styles/app.css:611` `.chip` 只有 `min-height: 36px`，没有 `::before` 扩展；量出来实际点击区就是 36，按规则不通过。如果扩展在别的分支或还没提交，合进来后复跑本用例即可。
- `.seg button`（app.css:466）只设了 `min-height: 44px`，宽度随文字（40px），建议加 `min-width: 44px`。
- `.note`（app.css:629）`padding: 6px 2px`，高 37，建议 `min-height: 44px`。
- toast 按钮（app.css:376）`min-height: 40px`，建议改成 44。

## 观察项（新发现，建议排期）

- **O-1（P2）保存失败时小屏的渠道/备注行被键盘盖住。** 在 iPhone SE（以及 Safari 视口 664 高的 iPhone 13）上，内联错误占了约 77px 后，`.meta` 在 420–478，`.keys` 从 426 / 423 开始，渠道/备注行几乎全部压在键盘下面（截图 `after-iphonese-webkit-d02-save-error.png`）。“取消”和“重试”不受影响，但用户在错误状态下改不了渠道和备注。iPhone 14 全屏（meta 533–591，键盘 603）和 15 Pro Max 没有这个问题。
- **O-2（P3）错误文案带技术细节。** 内联错误显示的是“保存失败：QA 模拟：存储空间不足 QuotaExceededError: QA 模拟：存储空间不足”，把异常名和原始消息直接拼给了用户，小屏上折成 3 行。建议按错误类型映射成中文（例如“存储空间不足，删掉一些照片或清理浏览器数据后再试”），原始信息只写日志。
- **O-3（P2）保存后 5 秒内 toast 盖住操作单按钮。** 保存一笔后马上点这条记录打开操作单，toast 还在（`Toast.tsx:12`，5000ms，z-index 80），压在操作单按钮上：SE 和 14 上“删除这笔”实际 35.5 高、“取消”23.5 高；15 Pro Max 上“删除这笔”整个被盖住（实际 0×0），“取消”41.5 高（截图 `after-iphone15pm-webkit-obs-toast-over-actions.png`）。before 版本一样，不是这次修复引入的。建议操作单打开时收起 toast，或把 toast 抬到操作单上方。
- O-1 在 iPhone 13/14 的 Safari 网页视口（664 高，未加到主屏）下会出现，加到主屏全屏（844）不会出现。

## 用例清单（app/tests/qa/p1-regression.spec.ts，3 个设备各跑一遍）

1. `D-01 数字 0–9 等宽：111.11 与 888.88 宽度相同；字体子集 ≤ 20 KB`
2. `D-02 保存失败：错误不遮住“取消”，“取消”在最上层且能点`
3. `D-03 分类区下沉：分类 / 备注行贴近键盘（约 12px），留白在算式提示和分类之间`（判定范围 8–16px）
4. `点击区复测：各状态实际点击区 ≥ 44×44（::before 扩展计入；被弹层盖住的不算）`（expect.soft，after 版本当前失败，原因见上表）
5. `观察：保存后 5 秒内 toast 是否盖住操作单按钮（只记录，不判失败）`

after（包）运行结果：12 通过，3 失败（3 台设备的第 4 条）。before 运行结果：D-01、D-02、D-03 在 3 台都失败（9 条）、第 4 条也失败、第 5 条通过（只记录）。这说明用例能区分修复前和修复后。

## 附：空状态（3168ea1）和 28 字子集（58b7684）有没有引入回归

- 空状态 `app/tests/qa/empty-state.spec.ts`：明细、统计、预算 × SE、14、15 Pro Max，9 条全部通过。空状态完整落在页标题和 Tab 之间，不和 FAB 重叠，上留白小于下留白（偏上）。截图 `design/qa-regression-p1/after-<设备>-empty-<页>.png`。这条是防回归检查，before 版本也通过。
- 28 字子集：包里的 `fonts/jz-serif.woff2` 和 58b7684 的文件逐字节一致。fontTools 检查 cmap：serif-chars.txt 的 109 个字全部在，N6 新增 28 字没有缺字。0–9 前进宽度都是 596，体积 19,904 B，不超过 20 KB。D-01 等宽在三台机型上照样成立。
