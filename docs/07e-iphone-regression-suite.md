# 07e iPhone 自动化回归套件（第一层）

- 日期：2026-11-30（UTC+8）
- 负责人：QA
- 被测：main 407b695 的前端构建（2026-11-30 12:3x 补字体基线和导出兜底时，main 17f99e3，前端代码相同）
- 数据：全部合成数据（`tests/iphone/fixtures.ts` 里的固定账本），不读任何真实账单，也不读任何 secrets

## 一条命令

```bash
cd app
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps webkit   # 第一次
pnpm e2e:iphone                                   # 没有 dist/ 会先 pnpm build
```

- 机型：Playwright 自带的 WebKit + iPhone 14 设备参数（UA、DPR 3、触屏）。视口 390×844，对应主屏全屏（standalone）时的可用区域。
- 被测地址：`http://127.0.0.1:4300`。本工作区 `dist/` 由 `node scripts/serve.mjs 4300` 提供；默认**不复用**端口上已有的服务（有就直接报错，免得连到别的工作区的构建）；确实想复用时设 `QA_REUSE_SERVER=1`。
- **不依赖 Xcode、iOS 模拟器或真机，也不需要 macOS**，Linux 和 CI 的 ubuntu runner 都能跑。
- 报告：`app/test-results/iphone/report/index.html`（`npx playwright show-report test-results/iphone/report`）。每条用例结束时的截图都在报告里，截图基线不一致时报告里有 expected / actual / diff 三张图。升级用例的截图在 `app/test-results/iphone/upgrade-evidence/`。
- 常用参数会原样传给 Playwright：`pnpm e2e:iphone -g 版本号`、`pnpm e2e:iphone --update-snapshots`。这两种情况会跳过升级阶段。

### 两个阶段

| 阶段      | 内容                                                                                        | 说明                                                                                               |
| --------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1 main    | `app/tests/iphone/*.spec.ts`                                                                | `playwright.iphone.config.ts`，项目 `iphone14`                                                     |
| 2 upgrade | `app/tests/qa/upgrade.spec.ts`（旧 M3 包 → 新包，同一 origin 原地升级，数据不丢、不被覆盖） | 项目 `iphone14-upgrade`。这个用例要自己在 4300 上先后起旧包和新包，所以单独一个阶段，`--workers=1` |

旧包来源按顺序取：环境变量 `QA_UPGRADE_OLD`（含 `serve.mjs` 和 `dist/` 的目录）；否则用 `QA_UPGRADE_OLD_REF`（默认 `680cda2`，即 M3 m3-mac 试用包对应的源码）从 git 历史构建。新包取本工作区 `dist/`。4300 被外部服务占着时，阶段 2 会跳过并打印原因（停掉该服务再跑）。`QA_SKIP_UPGRADE=1` 可以手动跳过。

两个阶段各产出一份 blob，最后合并成一份 HTML 报告。退出码：任一阶段有失败就非 0。预期失败（`test.fail`）算通过。

## 覆盖内容

| 文件                       | 内容                                                                                                                                                                                                                                                                                                                                                                                                                      | 条数              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `pages.spec.ts`            | 每个页面的 `toHaveScreenshot` 基线：明细（空、有数据）、记一笔、保存失败、行操作、统计、预算、我的（顶部、底部）。版本号和构建时间遮掉                                                                                                                                                                                                                                                                                    | 9                 |
| `safe-area.spec.ts`        | safe-area 注入（顶 47、底 34）是否生效；6 个页面 / 面板上可点控件不落进刘海区和 Home 指示条区；底部导航底边距 ≥ 34                                                                                                                                                                                                                                                                                                        | 8                 |
| `share.spec.ts`            | mock `navigator.share`：导出 JSON / CSV 在点击里调用分享、文件名对；分享被拒时改为下载并给重试                                                                                                                                                                                                                                                                                                                            | 3                 |
| `export-fallback.spec.ts`  | 导出兜底（§3A.8，高保真 5e/5f/5g）：没有 `navigator.share` 时 JSON 走下载、`canShare` 返回 false 时 CSV 走下载，拦截 download 校验文件名 `jizhang-export-20261130.*` 和内容；5f 全屏导出页（「导出数据」、等宽内容、Safari 提示、「复制全部」，预期失败）；5g 复制全部（剪贴板 = 页面内容 = 导出文件，toast 不挡「复制全部」，比对 boundingBox，预期失败）；只有一个「全部导出」入口（预期失败，从 share.spec.ts 移过来） | 5（3 条预期失败） |
| `font.spec.ts`             | JZ Serif 子集（58b7684 的 28 个补字）：字体文件 200、大小和 dist 一致、`document.fonts` 里 loaded；逐字兜底检测（含对照自检）；28 字和子集全集都在字体里；现有页面宋体固定文字没有落到兜底；截图基线（28 字字样、明细日期组「支出 / 收入」）；28 字在 App 固定文案里出现（预期失败）；「我的 › 记录条数」占位「…」不在子集（预期失败，P3）                                                                                | 9（2 条预期失败） |
| `offline.spec.ts`          | `context.setOffline`：SW 接管后断网刷新、记账、再刷新；断网时 `/api/*` 不被 SW 当成页面返回（SEC-01）                                                                                                                                                                                                                                                                                                                     | 2                 |
| `core.spec.ts`             | 记一笔、刷新后还在；删除 + 撤销                                                                                                                                                                                                                                                                                                                                                                                           | 2                 |
| `me.spec.ts`               | 「我的」底部版本号（3b24569）：文案和读屏名、长按 500ms 复制、短按不复制、复制提示 2 秒（预期失败）                                                                                                                                                                                                                                                                                                                       | 4                 |
| `categories.spec.ts`       | 系统分类编辑面板没有删除和隐藏（db713c7）；编辑面板没有类型切换、顶栏只读「支出分类 / 收入分类」；新增分类类型跟入口（6920a7e §11.3）；备份恢复改普通分类 type 被拒（13a）                                                                                                                                                                                                                                                | 6，全部预期失败   |
| `a11y-delete.spec.ts`      | 读屏删除入口（设计 §3A.6 ②）：每行一个视觉隐藏的「删除，{分类} {金额}元」按钮、焦点顺序、删后焦点落到「撤销」                                                                                                                                                                                                                                                                                                             | 3，全部预期失败   |
| `tests/qa/upgrade.spec.ts` | 升级门槛（阶段 2）                                                                                                                                                                                                                                                                                                                                                                                                        | 1                 |

### 实现方式

- **safe-area 注入**：Linux WebKit 里 `env(safe-area-inset-*)` 恒为 0。App 的样式都走 `tokens.css` 的 `--safe-t / --safe-b`，套件在 `<html>` 上用行内样式把它们覆盖成 iPhone 14 的值（47px / 34px），等价于真机主屏启动时 `env()` 给出的数。
- **mock 分享**：`tests/qa/share-mock.ts`，替换 `navigator.share / canShare`，记录文件名和调用时是否处在用户激活期间，可切换 resolve / NotAllowedError / AbortError / TypeError。
- **剪贴板**：替换 `navigator.clipboard.writeText` 为记录。
- **时间**：`page.clock.setFixedTime(2026-11-30 12:30 +08:00)`，截图稳定。
- **写入故障**：`tests/qa/idb-fault.ts` 的 `failWrites`。

### 字体：怎么发现「落到系统兜底字体」

- 截图看不出来：JZ Serif 是从思源宋体切出来的，Linux 上的兜底 Noto Serif CJK 字形几乎一样。真机上兜底是 Songti SC，差别也不明显。
- 做法：canvas 上分别用 `"JZ Serif", monospace` 和 `monospace` 按基线画同一个字，比 alpha 差异率。JZ Serif 有这个字时差异率在 0.5 以上；没有时两边都落到同一个兜底字体，差异率是 0。阈值取 0.05。
- 自检：每次都先测对照组，「月」（在子集里）必须判成命中，「弃」（不在子集里）必须判成兜底。对照不成立时用例直接报错，不会悄悄通过。
- 截图前都等 `document.fonts.ready`。
- 28 个字以 `design/font-glyphs.md` 的「交付版」和 58b7684 的 `serif-chars.txt` 为准：`分类导入出排每支%超已结` + `改笔新增收编辑设未暂无单过「」>`。现在 App 里只有「支出 / 收入」四个字出现在宋体文字里（明细日期组），其余 24 个字所在的页面（分类管理、导出数据、统计、预算、面板顶栏、空状态）迭代 1 还没做，所以「28 字在固定文案里出现」标预期失败。这些页面做出来以后，去掉 test.fail，并给每个位置补一张 `toHaveScreenshot`。

### 截图基线

- 位置：`app/tests/iphone/__screenshots__/*.png`，在 Linux WebKit（Playwright 1.65，webkit-2388）上生成，容差 `maxDiffPixelRatio: 0.01`，动画关闭。
- 界面有意改动后：`pnpm e2e:iphone --update-snapshots`，把新基线和改动一起提交，并在提交说明里写清哪些基线变了、为什么。
- `record-sheet-error.png` 记录的是现在的错误文案（带 QuotaExceededError，07a O-2）。前端按 31d2787 改文案后，这张基线要跟着更新。
- 截图基线是在 Linux box 上生成的（Debian 13，本机装了 Noto CJK 字体）。GitHub runner（ubuntu-latest）第一次跑时，如果系统字体不同（主要影响子集外的字：sans 正文、备注、分类名），截图会有差异，按下面的方式处理：
  1. 下载 artifact `qa-iphone-report`，在报告里看 expected / actual / diff。
  2. 差异只来自字体渲染（字形、字距），布局没变：在 runner 上用 `pnpm e2e:iphone --update-snapshots` 重新生成基线并提交，提交说明写明「CI runner 字体差异，重生成基线」。
  3. 布局也变了（错位、截断、遮挡）：按缺陷报，不更新基线。
- 字体兜底检测（`font.spec.ts`）不依赖截图，在哪台机器上结果都一样。

## 测不到的部分（需要真机人工看）

| 项                                                     | 原因                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 从主屏图标全屏启动（standalone、状态栏样式、启动画面） | 浏览器自动化只能模拟视口尺寸和 safe-area 数值，不能真的「添加到主屏幕」再从图标启动                          |
| 主屏图标、apple-touch-icon 的实际显示效果              | 由 iOS 主屏渲染，自动化看不到                                                                                |
| 系统分享面板是否真的弹出、能不能存到「文件」或发到微信 | Linux WebKit 没有 Web Share，用的是 mock。套件只能证明 App 在点击里调用了 `navigator.share` 并带了正确的文件 |
| 真机 Safari 的存储配额、系统回收 IndexedDB、低电量模式 | 只能用故障注入模拟写入失败                                                                                   |
| 真实的 safe-area（不同机型、横屏、灵动岛）             | 只注入了 iPhone 14 竖屏的数值                                                                                |
| 真机手势（左滑、系统返回手势冲突）、VoiceOver 实际朗读 | 只用 DOM 和读屏名断言，不等于 VoiceOver 实际体验                                                             |
| 真机剪贴板权限弹窗                                     | 剪贴板被替换成记录                                                                                           |

## CI

- 独立 workflow：`.github/workflows/qa-iphone.yml`，没有改动 `ci.yml`。运维已审过、可以合（2026-11-30 12:29）。按运维意见改了三处：`actions/checkout` 加 `persist-credentials: false`；触发路径加 `shared/schema/**`；删掉文件头的「需要运维 review」。actionlint 1.7.12 检查通过。
- 只给 `contents: read`，不读任何 secrets；ubuntu-latest；`fetch-depth: 0`（升级用例要从 git 历史构建旧包）；报告和升级截图作为 artifact 保留 14 天。
- 如果运维更想并进 `ci.yml`：在现有 `playwright` job 后面加一个 job，步骤同 `qa-iphone.yml`（checkout 用 `fetch-depth: 0`，`playwright install --with-deps webkit`，`pnpm build`，`pnpm e2e:iphone`，上传 `app/test-results/iphone/report`）。也可以下载 `quality` job 的 `web-dist` artifact 代替 `pnpm build`。

## 改动到的非 QA 路径

- `app/package.json`：只加了一行脚本 `"e2e:iphone": "node tests/iphone/run.mjs"`，没有新增依赖。

## 预期失败清单（实现后去掉 `test.fail`）

| 用例                                      | 依据                                    | 负责人              |
| ----------------------------------------- | --------------------------------------- | ------------------- |
| 「全部导出」唯一入口                      | 设计 §3A.8（迭代 1 只保留「全部导出」） | 前端                |
| 5f 全屏导出页                             | 设计 §3A.8，高保真 5f                   | 前端                |
| 5g 复制全部（剪贴板一致、toast 不挡按钮） | 设计 §3A.8，高保真 5g                   | 前端                |
| 28 字在 App 固定文案里出现                | design/font-glyphs.md，58b7684          | 前端（迭代 1 页面） |
| 「我的 › 记录条数」占位「…」不在子集      | serif-chars.txt                         | 前端（P3）          |
| 版本号复制提示 2 秒                       | 3b24569 / PM 12:13                      | 前端                |
| 系统分类编辑面板没有删除 / 隐藏 ×2        | db713c7                                 | 前端                |
| 编辑面板没有类型切换、只读显示类型 ×2     | 6920a7e §11.3                           | 前端                |
| 新增分类类型跟入口                        | 6920a7e §11.3                           | 前端                |
| 备份恢复改普通分类 type 被拒（13a）       | ADR-0018 (c)，1663de4                   | 前端                |
| 读屏删除入口 ×3                           | 设计 §3A.6 ②                            | 前端                |

## 当前状态（2026-11-30 12:3x，项目暂停）

- 已提交、能跑：本文件列出的全部用例。最后一次整套 `pnpm e2e:iphone` 共 52 条：37 通过，0 失败，15 预期失败（阶段 1 共 51 条，阶段 2 升级 1 条）。
- `qa-iphone.yml` 已按运维意见改完，actionlint 通过。

### 暂停时未做

- 24 个补字所在页面（分类管理、导出数据、统计、预算、面板顶栏、空状态）的逐位置截图基线。这些页面还没实现，只用一条预期失败的用例占位；页面做出来以后再补。
- 5f / 5g 在真正的主屏模式下自动进入全屏页（下载失败以后）。现在只覆盖常驻入口「下载没反应？查看并复制内容」这一条路径。
- 截图基线在 GitHub runner 上的首跑核对（见「截图基线」一节的处理方式）。
- 预期失败清单里的功能，等前端实现后去掉 `test.fail` 重跑。
- 前端暂停前交的 P2/P3 小批次（本地 main：407b695、f056052、58e01c2 等）还没回归。恢复后第一件事：
  1. 在 iPhone SE、iPhone 14、iPhone 15 Pro Max 三个机型上回归这批改动。
  2. 去掉 5 类已修好的预期失败标记：点击区、保存失败文案、「界面不出现技术细节」、版本号复制提示 2 秒，以及其余随这批修好的条目。在包含这批提交的构建上，这些用例现在会意外通过（unexpected pass），这是预期内的，不是新缺陷。
  3. 重新生成 `record-sheet-error.png`（保存失败文案改了，旧基线对不上，也是预期内的）。
- 前端还有 2 条已知问题待确认：
  1. 「我的」页的复制提示会盖住版本号。
  2. iPhone SE 上出现错误条时，会遮住分类区。
