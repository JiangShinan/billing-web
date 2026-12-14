# 07f 布局几何检查（pnpm e2e:layout）

- 日期：2026-12-03（UTC+8）｜负责人：测试运维｜被测：main `d957bdc`
- 数据：全部合成数据（备注一律「示例·」开头，`app/tests/layout/fixtures.ts`），不读真实账单，不读 secrets
- 机型：WebKit，iPhone SE 375×667（safe 20/0）、iPhone 14 390×844（47/34）、iPhone 15 Pro Max 430×932（59/34）。safe-area 按机型注入 `--safe-t/--safe-b`
- 规模：约 40 个状态 × 3 机型（含更新提示条 5 个状态、记一笔面板上的 toast 1 个）的检查（共量了约 1800 个可点元素、3600 个文字块、980 个对齐组），另有 17 条工具自测（反向验证）。测量前等 `document.fonts.ready` 和有限次入场动画结束。

## 怎么跑

```bash
cd app
pnpm install --frozen-lockfile && pnpm exec playwright install --with-deps webkit   # 第一次
pnpm e2e:layout                       # 没有 dist/ 会先 pnpm build；默认端口 4350
pnpm e2e:layout --project=iphone14-webkit -g 统计      # 只跑一个机型 / 一部分
LAYOUT_PORT=4351 pnpm e2e:layout      # 4350 被占用时换端口（占用时脚本会直接报错，不会误测别人的服务）
```

- 被测的是**当前工作区的 `dist/`**。**测前端 feature 分支**：进那个分支的工作区（或 `git worktree`），`pnpm build && pnpm e2e:layout`；
  或者自己起好构建，`LAYOUT_BASE_URL=http://127.0.0.1:xxxx pnpm e2e:layout`（此时不起 webServer、不检查 dist）。
- 产物（`app/test-results/`，不进 git）：
  - `layout-evidence/<机型>-<状态>.txt|png|json`：**只有失败或登记在案的问题才有**。txt 是可读报告（哪两个元素、选择器 / 文字、坐标、重叠面积），png 是带高亮框的标注截图（红 = 失败，橙 = 已登记的已知问题，序号对应 txt 里的编号）
  - `layout-evidence/coverage/*.json`：每个状态的覆盖统计（量了多少元素、每个可点元素的实际点击区）
  - `layout-report/index.html`：Playwright HTML 报告（附件里有同样的 txt / png / json）
- 不依赖 Xcode / 模拟器，不需要任何 secrets，没有外网访问。

## 检查什么

核心在 `app/tests/helpers/layout-geometry.ts`（整段在页面里执行，用 `getBoundingClientRect` / `Range.getClientRects` / `elementFromPoint`）。

| 规则 | kind | 判定 |
|---|---|---|
| **点击区 ≥44×44 且不被遮挡**（PM 通用规则） | `hit-area`、`covered`、`dock-covers`、`toast-covers` | 对所有可点元素（button、a[href]、input/select（透明控件按外层 label 算）、label、`[role=button/tab/switch…]`、带 tabindex 的、`tx-row`）：在可见盒子内按 ≤6px 的网格做 `elementFromPoint`，命中自己或后代才算；被别的元素拿走超过 8% 样本就报「谁盖住了谁、盖住百分之几、被盖区域」。再从中心向四个方向每 1px 探测，连续命中长度 = 实际点击区，宽或高 <44 就报（含 `::before` 扩出盒子的热区）。圆角外面不算它的点击区（FAB）。覆盖者按图层分：Dock、toast、别的元素（相邻 h1、下一行……） |
| 重叠 | `overlap` | 可点元素和文字块两两比较（父子除外），相交 >1.5px 报，给出面积。Dock / toast 是白名单悬浮层，另有专门规则；文字取字形范围（上下各收 12%），避免字体内容区蹭边 |
| toast 盖住固定层里的可点元素 | `toast-covers` | 点击穿透的 toast 视觉上盖住也报（只用 elementFromPoint 会漏）。**toast 压在随页面滚动的内容上（例如明细最下面的行）只作提示，不算失败**：它是几秒的悬浮条，内容可以滚开 |
| 越界 | `hscroll`、`out-of-viewport`、`overflow`、`safe-area` | 页面横向滚动；元素超出视口左右（包括被滚动区整个裁掉的）、固定层超出上下；文字超出自身容器、被祖先 `overflow:hidden` 截断（刻意的单行省略号除外）；可点元素或文字进入刘海 / Home 指示条区域 |
| 单字折行 | `short-text-wrapped`、`orphan-char` | 逐字取 rect 分行：≤8 个字折成多行；多行文字末行只剩 1 个字 |
| 流水行副标题单行 | `subtitle` | 明细 / 下钻共用的 TxRow：`.s` 必须只占一行；分类名（`.s-n`）放不下时必须是 nowrap + overflow:hidden + text-overflow:ellipsis；渠道 + 时间（`.s-r`）、金额（`.a`）单行、不被截、不压到文字列。名字被挤到 <12px 只报 warn。覆盖见 `tests/layout/subtitle.spec.ts`（150 行压力矩阵） |
| 对齐 ±1px | `align` | `DEFAULT_ALIGN` 里的规则：流水行左右缘、金额右缘、印章左缘与尺寸、日标题 / 小计、分类印章顶与中线、键盘键、Dock 按钮、我的页键值、统计排行 / 图例 |
| Dock 遮挡 | `dock-covers` | 只有「滚动内容且还没滚到底」时，被 Dock 暂时盖住不算；滚到底、或固定元素被 Dock 盖住都报 |

页面可滚动时自动「滚动扫描」：每 0.8 屏量一次（合并去重），有弹层或 toast 时不扫。

## 怎么给新页面 / 新状态加覆盖

1. 在 `app/tests/layout/pages.spec.ts` 里加 `test()`：走到那个状态（用 `seedRows(app, RICH())` 造账本；toast 状态要先 `showsToast`；统计类要先 `statsReady`），最后 `check('页面·状态', { page: app, opts: layoutOpts, info })`。三个机型自动跑。
2. 页面有新的「应该对齐」的结构：在 `layout-geometry.ts` 的 `DEFAULT_ALIGN` 加一行（`selector` + 边 + `all/row/col`），或在 `check` 的 opts 里 `align: [...]` 只给这个页面加。
3. 新页面第一次跑出来的问题：**先判断是不是真问题**。是真问题 → 登记到 `tests/layout/known.ts`（状态名 → `{ kind, match, reason, devices? }`，`reason` 写清楚原因和建议）。不是真问题 → 改检查逻辑，不要放宽阈值。
4. 已登记的问题**必须仍然出现**，修好后用例会失败并提示「已知问题没有再出现」，到 `known.ts` 删掉那条（这样登记不会烂在里面）。

## 白名单规则（只有这几种）

- `data-layout-allow-overlap`：元素或祖先带这个属性，不参与重叠比较（刻意叠放的装饰）
- `data-layout-allow-offscreen`：允许超出视口左右（横向滑动容器；只横向滚的容器会自动识别）
- `data-layout-allow-overflow`：允许文字超出 / 被截断
- Dock、toast、圆角热区、读屏专用的 1px 元素、disabled 元素是内置规则，不算白名单
- 加属性要在 PR 里写明设计依据；**不允许**用白名单或放宽阈值来消掉真问题，真问题进 `known.ts`

## 反向验证（`tests/layout/selftest.spec.ts`，也在 e2e:layout 里跑）

往页面注入 CSS / DOM 制造问题，先确认注入前这一类问题不存在，再确认注入后被报出；三个机型都过，连跑 3 轮稳定：

| 注入 | 被报出的 kind |
|---|---|
| 金额推到备注上 | `overlap`（文字 × 文字，给出面积） |
| 下一行 margin-top:-26px 压住上一行 | `overlap` + `covered`（点击区被下一行抢走） |
| 金额推出屏幕右侧；`.app{min-width:900px}` | `out-of-viewport`；`hscroll` |
| 备注框 30px 宽 + overflow:hidden | `overflow` |
| Dock 下沉进 Home 指示条区 | `safe-area` |
| 第二行金额右缘偏 3px；分类印章偏 2px | `align` |
| `h1{width:1.1em}` | `short-text-wrapped`（「我 / 的」） |
| 导出按钮压到 30 高 | `hit-area`（实际点击区 N×30） |
| **点击区四种遮挡**①滚到底后去掉底部留白，版本按钮落到 Dock 下面 | `dock-covers`（同时验证「没滚到底时 Dock 下的滚动内容不算」） |
| ②一个 h1 盒子盖住上面按钮下缘 18px | `covered`（「被 h1#__inject 盖住」） |
| ③相邻行盒子互相压住 | `covered` |
| ④toast 压到记一笔面板的分类格上（可点击 / 点击穿透两种；toast 用「再记」在面板上弹出） | `toast-covers` |
| ⑤更新提示条从占位变成悬浮，盖住页标题 | `covered` / `overlap` / `out-of-viewport` |
| ⑥更新提示条按钮（`update-now` / `update-later`）压到 30px 高 | `hit-area` |
| 报告格式 | 失败信息含元素、坐标、`px²`；标注截图落盘；过期的已知问题条目会让用例失败 |

## 在 main `d957bdc` 上的自测结果（真问题，已登记 `known.ts`，附标注截图 `docs/qa-evidence/layout/`）

| # | 问题 | 规则 | 范围 | 建议 | 截图 |
|---|---|---|---|---|---|
| 1 | 「我的」页 toast 压在 Dock 上（盖住 4–5 个按钮，含「记」FAB），toast 可点击会拦截 Dock。原因：toast 的 bottom 由 `[data-toast-anchor]`（版本行）推算，版本行在视口外时 toast 贴屏幕底。旧的粘性「有新版本」toast 已被更新提示条取代（占位，不盖内容），不再属于这一类 | `toast-covers` | 导出后、恢复成功、分享被拒，3 机型（142a53b 实测；「版本号复制」在新版面下三机型都不再中招，登记已删） | 前端：锚点只取视口内的；或「我的」页不设锚点、toast 固定在 Dock 上方 | `toast-covers-dock-me-iphone14.png` |
| 2 | ~~统计页分类图例每行是 button，高 30px~~ | `hit-area` | — | **已修**（饼图分支 b956433 把行高提到 44），`known.ts` 里的 R.LEGEND 豁免已删除 | — |
| 3 | 统计页日柱状图 28–31 根柱子，单根 `button.col` 宽 6–10px | `hit-area` | 统计页各状态，3 机型 | **PM 已拍板（2026-12-14，month-switch 回归后）**：保留 `known.ts`（R.BARS）登记。指针选日由整块柱图按横坐标吸附，柱间点击选最近一天，柱图可点高度三机型连续 120px；单根 `button.col` 供键盘和读屏逐日选择，几何检查按单根按钮判断，因此保留登记 | `stats-bars-10px-iphonese.png` |
| 4 | 错误条「知道了」按钮盒子 42×44，实际点击区 43×45，宽差 1px | `hit-area` | 明细删除失败、我的恢复失败，3 机型 | 前端 min-width:44 | `errbar-ok-button-43px-iphone14.png` |
| 5 | PRD 上限金额（¥9,999,999.99）下合计卡的大号金额超出容器（支出超出 74px，被卡片裁掉），收入也超 | `overflow`、`out-of-viewport` | 明细，3 机型 | 前端：金额按位数缩字号 | `hero-extreme-amount-iphonese.png` |
| 6 | 记一笔金额 12 位字符走 `.m` 号，390 宽下 ¥1,235,667.39 超出输出框 21px（SE / 15PM 不超） | `overflow` | 记一笔，仅 iPhone 14 | 前端：字号分档按宽度而不是字符数 | `sheet-amount-overflow-iphone14.png` |
| 7 | 统计页「11月30日 周一 · 今天」在 375 宽 + 极端金额下折成「…今 / 天」，末行只剩 1 个字 | `orphan-char` | 统计·极端大金额，仅 SE | 前端：nowrap 或缩字距 | — |

## 已知问题：WebKit 加载后视口加高，页面仍按加载时的高度，底部被裁（不在 `known.ts`，PM 2026-12-14 决定登记、另行排查，不阻塞 month-switch）

- 现象：WebKit 里以 664 高加载，再把视口加高到 844，html/body 仍是 664。之后打开月份面板，下半截（5–12 月和「回到本月」）被裁掉、点不到。
- 先打开面板再加高时，面板完整，但停在旧底边（664）。
- main `a915b77` 上记一笔面板同样被裁（键盘下半截），不是 month-switch 引入的。
- Chromium 没有这个问题。
- 真机上地址栏收起或旋转时是否会这样，还没确认。

排查结论（项目经理 2026-12-14）：开发判断问题出在 Playwright WebKit 的 isMobile 移动模拟，不是应用 CSS。触发条件是加载后的第一次视口变化，并且变化后的宽高正好等于该模拟的 screen 尺寸。之后任何一次别的尺寸变化，或者按原值重写一次 viewport meta，都能恢复。产品代码不修。测试侧规避：以后若有用例在加载后改变视口高度，加高前先改一次宽度，或者不要把高度正好设成 screen 高度。现有用例是先定好视口再加载，不受影响。

提示（不算失败）：toast 暂时盖住明细最下面的行 / 我的页「从 JSON 恢复」按钮（滚动内容），见各状态报告里的「提示」。

没有查出：重叠、对齐偏差、横向滚动、刘海 / Home 指示条冲突、记一笔面板和行操作弹层的任何问题（这些规则的灵敏度由上面的反向验证保证）。

## 更新提示条怎么触发

提示条状态在 `update-store` 模块里，没有外部入口。`fixtures.ts` 的 `showUpdateBanner()` 用真实路径触发：初始化脚本把 `ServiceWorkerRegistration.prototype.waiting` 换成「`window.__fakeWaiting` 为真时返回一个假 worker」，页面里置位后，启动轮询（前 15 秒）或切回前台的检查读到 waiting，就 `markUpdateReady`。用例只看、不点「更新」（点了会给假 worker postMessage 并刷新）。测的状态：明细 / 我的 / 统计 / 分类下钻带提示条、点「稍后」后内容回位、记一笔面板打开时提示条让路。

滚动扫描时一行只露出滚动区边缘 <8px 的一条（其余已滚出），设备像素取整会让邻行抢走这一条，这种露出的细条不参与遮挡判定（点不了，滚进来时按完整样本再量）。

## 已知局限

- 键盘弹出、真机 safe-area、字体渲染差异不在范围内（Linux WebKit，`env(safe-area-inset-*)` 靠注入）
- 对齐规则是白名单式（只查登记过的结构），新结构要自己加
- 点击区探测按中心十字线 + 网格；形状特别不规则的热区（镂空）可能漏检

## 分类下钻页（统计 → 点排行行）

pages.spec.ts 的「分类下钻」组：餐饮多笔 + 长备注、收入分类、6 字长分类名、长分类名 + 渠道 + 大金额 / 极端金额（行副标题）、极端大金额、行操作弹层、删光后空状态 + toast、带更新提示条（3 种进入顺序）。三机型。

**滚动区要取可见的**：下钻时统计页的 `main.scroll` 仍挂在 DOM 里（display:none），`document.querySelector('main.scroll')` 会取到它，导致「页面随内容滚动」的判断和滚动扫描都落在隐藏页上，下钻页的行被误报为压在 FAB / Dock 下（SE 带提示条时 overlap 3 条）。工具和用例统一用「第一个有盒子且不是 visibility:hidden 的 main.scroll」；Playwright 侧用 `main.scroll:visible`。

